ALTER TABLE public.mend_sources ADD COLUMN IF NOT EXISTS access_tier text NOT NULL DEFAULT 'members';
ALTER TABLE public.mend_sources ADD COLUMN IF NOT EXISTS product_identifiers text[] NOT NULL DEFAULT '{}';
UPDATE public.mend_sources SET access_tier='public' WHERE source_type='programs';
UPDATE public.mend_sources s SET access_tier='product', product_identifiers=COALESCE((
  SELECT array_agg(DISTINCT p.slug) FROM public.lessons l JOIN public.products p ON p.org_id=l.org_id
  WHERE l.id=s.lesson_id AND (p.includes_all_courses OR EXISTS(SELECT 1 FROM public.product_courses pc WHERE pc.product_id=p.id AND pc.course_id=l.course_id))),'{}')
WHERE s.lesson_id IS NOT NULL;
ALTER TABLE public.mend_sources ADD CONSTRAINT mend_sources_access_tier_check CHECK (access_tier IN ('public','members','product'));
COMMENT ON COLUMN public.mend_sources.access_tier IS 'Who the Guide may use this source for: public (website + members), members (signed-in), product (members entitled to product_identifiers; lessons also via course access).';

ALTER TABLE public.mend_settings ADD COLUMN IF NOT EXISTS suggest_paid_lessons boolean NOT NULL DEFAULT true;
ALTER TABLE public.mend_settings ADD COLUMN IF NOT EXISTS nudge_template text NOT NULL DEFAULT 'This is covered in depth in {where}.';

CREATE TABLE public.mend_daily_nudges (org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE, day date NOT NULL DEFAULT current_date, nudges integer NOT NULL DEFAULT 0, PRIMARY KEY (org_id, day));
GRANT ALL ON public.mend_daily_nudges TO service_role;
ALTER TABLE public.mend_daily_nudges ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.mend_count_nudge(_org uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  INSERT INTO public.mend_daily_nudges(org_id, day, nudges) VALUES (_org, current_date, 1)
  ON CONFLICT (org_id, day) DO UPDATE SET nudges = public.mend_daily_nudges.nudges + 1
$$;
REVOKE ALL ON FUNCTION public.mend_count_nudge(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mend_count_nudge(uuid) TO service_role;

-- Product identifiers a member owns: active product entitlements, plus "workshop" for a confirmed Live Couples Workshop seat.
CREATE OR REPLACE FUNCTION public.mend_owned_products(_uid uuid, _org uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM (
    SELECT p.slug AS x FROM public.member_entitlements e JOIN public.products p ON p.id=e.product_id WHERE e.org_id=_org AND e.user_id=_uid AND e.status='active'
    UNION SELECT 'workshop' FROM public.event_registrations r JOIN public.program_events ev ON ev.id=r.event_id WHERE r.org_id=_org AND r.user_id=_uid AND r.status='confirmed' AND ev.kind='intensive'
  ) t
$$;
REVOKE ALL ON FUNCTION public.mend_owned_products(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mend_owned_products(uuid, uuid) TO service_role;

-- _scope: 'public' (website), 'member' (public + members + owned product), 'all' (admin).
CREATE OR REPLACE FUNCTION public.mend_source_allowed(_tier text, _products text[], _lesson uuid, _scope text, _owned text[], _uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE
    WHEN _scope='all' THEN true
    WHEN _tier='public' THEN true
    WHEN _scope<>'member' THEN false
    WHEN _tier='members' THEN true
    WHEN _tier='product' THEN (_products && COALESCE(_owned,'{}'))
      OR (_lesson IS NOT NULL AND _uid IS NOT NULL AND EXISTS(SELECT 1 FROM public.lessons l WHERE l.id=_lesson AND public.has_course_access(_uid, l.course_id)))
    ELSE false END
$$;
REVOKE ALL ON FUNCTION public.mend_source_allowed(text, text[], uuid, text, text[], uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mend_source_allowed(text, text[], uuid, text, text[], uuid) TO service_role;

-- Filters by tier BEFORE similarity ranking.
CREATE OR REPLACE FUNCTION public.match_mend_chunks_scoped(_org uuid, _embedding vector(3072), _count integer, _scope text, _owned text[], _uid uuid) RETURNS TABLE(id uuid, source_id uuid, content text, similarity double precision) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT c.id, c.source_id, c.content, (1-(c.embedding::halfvec(3072) <=> _embedding::halfvec(3072)))::double precision
  FROM public.mend_chunks c JOIN public.mend_sources s ON s.id=c.source_id
  WHERE c.org_id=_org AND s.status='indexed' AND public.mend_source_allowed(s.access_tier, s.product_identifiers, s.lesson_id, _scope, _owned, _uid)
  ORDER BY c.embedding::halfvec(3072) <=> _embedding::halfvec(3072) LIMIT LEAST(GREATEST(_count,1),20)
$$;
REVOKE ALL ON FUNCTION public.match_mend_chunks_scoped(uuid, vector, integer, text, text[], uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_mend_chunks_scoped(uuid, vector, integer, text, text[], uuid) TO service_role;

-- Product-tier sources the caller may NOT use: returns ids and scores only, never text (for upsell nudges).
CREATE OR REPLACE FUNCTION public.match_mend_locked_sources(_org uuid, _embedding vector(3072), _owned text[], _uid uuid) RETURNS TABLE(source_id uuid, similarity double precision) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT c.source_id, max((1-(c.embedding::halfvec(3072) <=> _embedding::halfvec(3072)))::double precision) AS similarity
  FROM public.mend_chunks c JOIN public.mend_sources s ON s.id=c.source_id
  WHERE c.org_id=_org AND s.status='indexed' AND s.access_tier='product' AND NOT public.mend_source_allowed(s.access_tier, s.product_identifiers, s.lesson_id, 'member', _owned, _uid)
  GROUP BY c.source_id ORDER BY 2 DESC LIMIT 3
$$;
REVOKE ALL ON FUNCTION public.match_mend_locked_sources(uuid, vector, text[], uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_mend_locked_sources(uuid, vector, text[], uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mend_admin_usage(_org uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.is_org_admin(auth.uid(),_org) THEN jsonb_build_object(
    'threads',(SELECT count(*) FROM public.mend_threads WHERE org_id=_org),
    'members',(SELECT count(DISTINCT user_id) FROM public.mend_threads WHERE org_id=_org),
    'messages',(SELECT count(*) FROM public.mend_messages WHERE org_id=_org AND role='user'),
    'positive',(SELECT count(*) FROM public.mend_feedback WHERE org_id=_org AND value=1),
    'negative',(SELECT count(*) FROM public.mend_feedback WHERE org_id=_org AND value=-1),
    'nudges',(SELECT COALESCE(sum(nudges),0) FROM public.mend_daily_nudges WHERE org_id=_org),
    'nudges_30d',(SELECT COALESCE(sum(nudges),0) FROM public.mend_daily_nudges WHERE org_id=_org AND day > current_date - 30),
    'top_sources',(SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM (SELECT s.id,s.title,count(*) AS uses FROM public.mend_messages m CROSS JOIN LATERAL jsonb_array_elements(m.sources) j JOIN public.mend_sources s ON s.id=(j->>'sourceId')::uuid WHERE m.org_id=_org GROUP BY s.id,s.title ORDER BY uses DESC LIMIT 10) x)
  ) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.mend_admin_usage(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mend_admin_usage(uuid) TO authenticated;