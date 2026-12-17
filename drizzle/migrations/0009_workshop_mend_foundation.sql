CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.event_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.program_events(id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','full','past')),
  note text,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id, starts_on)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_dates TO authenticated;
GRANT ALL ON public.event_dates TO service_role;
ALTER TABLE public.event_dates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "event dates member read" ON public.event_dates FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event dates admin insert" ON public.event_dates FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event dates admin update" ON public.event_dates FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event dates admin delete" ON public.event_dates FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.program_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  event_date_id uuid REFERENCES public.event_dates(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_registrations TO authenticated;
GRANT ALL ON public.event_registrations TO service_role;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "event registrations owner read" ON public.event_registrations FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event registrations admin insert" ON public.event_registrations FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event registrations admin update" ON public.event_registrations FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "event registrations admin delete" ON public.event_registrations FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.enforce_event_child_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'event_dates' THEN
    IF NOT EXISTS (SELECT 1 FROM public.program_events e WHERE e.id = NEW.event_id AND e.org_id = NEW.org_id) THEN RAISE EXCEPTION 'event does not belong to organization'; END IF;
    IF NEW.ends_on < NEW.starts_on THEN RAISE EXCEPTION 'event end date cannot precede start date'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.program_events e WHERE e.id = NEW.event_id AND e.org_id = NEW.org_id) THEN RAISE EXCEPTION 'event does not belong to organization'; END IF;
    IF NEW.event_date_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.event_dates d WHERE d.id = NEW.event_date_id AND d.event_id = NEW.event_id AND d.org_id = NEW.org_id) THEN RAISE EXCEPTION 'event date does not belong to event'; END IF;
    IF NOT public.is_org_member(NEW.user_id, NEW.org_id) THEN RAISE EXCEPTION 'user is not an organization member'; END IF;
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END $$;
CREATE TRIGGER event_dates_org BEFORE INSERT OR UPDATE ON public.event_dates FOR EACH ROW EXECUTE FUNCTION public.enforce_event_child_org();
CREATE TRIGGER event_registrations_org BEFORE INSERT OR UPDATE ON public.event_registrations FOR EACH ROW EXECUTE FUNCTION public.enforce_event_child_org();

CREATE OR REPLACE FUNCTION public.request_workshop_date(_event uuid, _date uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _org uuid; _registration uuid;
BEGIN
  SELECT e.org_id INTO _org FROM public.program_events e JOIN public.event_dates d ON d.event_id=e.id AND d.id=_date WHERE e.id=_event AND e.published AND d.status='open' AND d.ends_on >= current_date;
  IF _org IS NULL OR NOT public.has_event_access(auth.uid(), _event) THEN RAISE EXCEPTION 'Workshop date is unavailable'; END IF;
  INSERT INTO public.event_registrations(org_id,event_id,user_id,event_date_id,status,requested_at,confirmed_at)
  VALUES(_org,_event,auth.uid(),_date,'requested',now(),null)
  ON CONFLICT(event_id,user_id) DO UPDATE SET event_date_id=excluded.event_date_id,status='requested',requested_at=now(),confirmed_at=null,updated_at=now()
  RETURNING id INTO _registration;
  PERFORM public.enqueue_ghl_event(_org,auth.uid(),'workshop_date_requested',jsonb_build_object('event_id',_event,'event_date_id',_date), 'workshop-date:'||auth.uid()::text||':'||_event::text||':'||_date::text);
  RETURN _registration;
END $$;
REVOKE ALL ON FUNCTION public.request_workshop_date(uuid,uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_workshop_date(uuid,uuid) TO authenticated;

CREATE TABLE public.mend_settings (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Mend',
  tagline text NOT NULL DEFAULT 'Your guide through healing, grounded in Healing Broken Trust''s teaching',
  access_mode text NOT NULL DEFAULT 'program_owners' CHECK (access_mode IN ('all_members','program_owners')),
  daily_message_limit integer NOT NULL DEFAULT 50 CHECK (daily_message_limit BETWEEN 1 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.mend_settings TO authenticated;
GRANT ALL ON public.mend_settings TO service_role;
ALTER TABLE public.mend_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend settings member read" ON public.mend_settings FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "mend settings admin insert" ON public.mend_settings FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "mend settings admin update" ON public.mend_settings FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.mend_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (source_type IN ('file','pasted_text','podcast','youtube','lesson')),
  audience text NOT NULL DEFAULT 'general' CHECK (audience IN ('betrayed','unfaithful','couples','general')),
  title text NOT NULL,
  source_url text,
  file_path text,
  podcast_episode_id uuid REFERENCES public.podcast_episodes(id) ON DELETE SET NULL,
  lesson_id uuid REFERENCES public.lessons(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','indexed','failed')),
  error text,
  chunk_count integer NOT NULL DEFAULT 0,
  content_hash text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mend_sources TO authenticated;
GRANT ALL ON public.mend_sources TO service_role;
ALTER TABLE public.mend_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend sources admin read" ON public.mend_sources FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "mend sources admin insert" ON public.mend_sources FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "mend sources admin update" ON public.mend_sources FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "mend sources admin delete" ON public.mend_sources FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.mend_source_bodies (
  source_id uuid PRIMARY KEY REFERENCES public.mend_sources(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mend_source_bodies TO service_role;
ALTER TABLE public.mend_source_bodies ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mend_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.mend_sources(id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  embedding vector(3072) NOT NULL,
  token_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_id,chunk_index)
);
GRANT ALL ON public.mend_chunks TO service_role;
ALTER TABLE public.mend_chunks ENABLE ROW LEVEL SECURITY;
CREATE INDEX mend_chunks_embedding_idx ON public.mend_chunks USING hnsw ((embedding::halfvec(3072)) halfvec_cosine_ops);

CREATE TABLE public.mend_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  title text NOT NULL DEFAULT 'New conversation',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mend_threads TO authenticated;
GRANT ALL ON public.mend_threads TO service_role;
ALTER TABLE public.mend_threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend threads owner read" ON public.mend_threads FOR SELECT TO authenticated USING (user_id=auth.uid() AND public.is_org_member(auth.uid(),org_id));
CREATE POLICY "mend threads owner insert" ON public.mend_threads FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND public.is_org_member(auth.uid(),org_id));
CREATE POLICY "mend threads owner update" ON public.mend_threads FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid() AND public.is_org_member(auth.uid(),org_id));
CREATE POLICY "mend threads owner delete" ON public.mend_threads FOR DELETE TO authenticated USING (user_id=auth.uid());

CREATE TABLE public.mend_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES public.mend_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  sdk_message_id text,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  safety_category text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(thread_id,sdk_message_id)
);
GRANT SELECT, INSERT, DELETE ON public.mend_messages TO authenticated;
GRANT ALL ON public.mend_messages TO service_role;
ALTER TABLE public.mend_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend messages owner read" ON public.mend_messages FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY "mend messages owner insert" ON public.mend_messages FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND EXISTS (SELECT 1 FROM public.mend_threads t WHERE t.id=thread_id AND t.user_id=auth.uid() AND t.org_id=org_id));
CREATE POLICY "mend messages owner delete" ON public.mend_messages FOR DELETE TO authenticated USING (user_id=auth.uid());

CREATE TABLE public.mend_feedback (
  message_id uuid PRIMARY KEY REFERENCES public.mend_messages(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  value smallint NOT NULL CHECK (value IN (-1,1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mend_feedback TO authenticated;
GRANT ALL ON public.mend_feedback TO service_role;
ALTER TABLE public.mend_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend feedback owner read" ON public.mend_feedback FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY "mend feedback owner insert" ON public.mend_feedback FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND EXISTS (SELECT 1 FROM public.mend_messages m WHERE m.id=message_id AND m.user_id=auth.uid() AND m.org_id=org_id AND m.role='assistant'));
CREATE POLICY "mend feedback owner update" ON public.mend_feedback FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
CREATE POLICY "mend feedback owner delete" ON public.mend_feedback FOR DELETE TO authenticated USING (user_id=auth.uid());

CREATE TABLE public.mend_daily_usage (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  usage_date date NOT NULL DEFAULT current_date,
  message_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY(org_id,user_id,usage_date)
);
GRANT SELECT ON public.mend_daily_usage TO authenticated;
GRANT ALL ON public.mend_daily_usage TO service_role;
ALTER TABLE public.mend_daily_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mend usage owner read" ON public.mend_daily_usage FOR SELECT TO authenticated USING (user_id=auth.uid());

CREATE TABLE public.mend_safety_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('suicide_self_harm','harm_to_others','domestic_violence','child_risk')),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.mend_safety_events TO service_role;
ALTER TABLE public.mend_safety_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.enforce_mend_child_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_TABLE_NAME='mend_source_bodies' AND NOT EXISTS(SELECT 1 FROM public.mend_sources s WHERE s.id=NEW.source_id AND s.org_id=NEW.org_id) THEN RAISE EXCEPTION 'source does not belong to organization'; END IF;
  IF TG_TABLE_NAME='mend_chunks' AND NOT EXISTS(SELECT 1 FROM public.mend_sources s WHERE s.id=NEW.source_id AND s.org_id=NEW.org_id) THEN RAISE EXCEPTION 'source does not belong to organization'; END IF;
  IF TG_TABLE_NAME='mend_messages' AND NOT EXISTS(SELECT 1 FROM public.mend_threads t WHERE t.id=NEW.thread_id AND t.org_id=NEW.org_id AND t.user_id=NEW.user_id) THEN RAISE EXCEPTION 'message does not belong to thread owner'; END IF;
  IF TG_TABLE_NAME='mend_feedback' AND NOT EXISTS(SELECT 1 FROM public.mend_messages m WHERE m.id=NEW.message_id AND m.org_id=NEW.org_id AND m.user_id=NEW.user_id AND m.role='assistant') THEN RAISE EXCEPTION 'feedback does not belong to answer owner'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER mend_source_bodies_org BEFORE INSERT OR UPDATE ON public.mend_source_bodies FOR EACH ROW EXECUTE FUNCTION public.enforce_mend_child_org();
CREATE TRIGGER mend_chunks_org BEFORE INSERT OR UPDATE ON public.mend_chunks FOR EACH ROW EXECUTE FUNCTION public.enforce_mend_child_org();
CREATE TRIGGER mend_messages_org BEFORE INSERT OR UPDATE ON public.mend_messages FOR EACH ROW EXECUTE FUNCTION public.enforce_mend_child_org();
CREATE TRIGGER mend_feedback_org BEFORE INSERT OR UPDATE ON public.mend_feedback FOR EACH ROW EXECUTE FUNCTION public.enforce_mend_child_org();

CREATE OR REPLACE FUNCTION public.mend_has_access(_uid uuid,_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.is_org_admin(_uid,_org) OR EXISTS(
    SELECT 1 FROM public.mend_settings s WHERE s.org_id=_org AND public.is_org_member(_uid,_org) AND (
      s.access_mode='all_members' OR EXISTS(SELECT 1 FROM public.member_entitlements e JOIN public.products p ON p.id=e.product_id WHERE e.org_id=_org AND e.user_id=_uid AND e.status='active' AND p.slug LIKE '%-program')
    )
  )
$$;
REVOKE ALL ON FUNCTION public.mend_has_access(uuid,uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.mend_has_access(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.mend_consume_daily_message(_org uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _limit integer; _count integer;
BEGIN
  IF NOT public.mend_has_access(auth.uid(),_org) THEN RAISE EXCEPTION 'Mend access required'; END IF;
  SELECT daily_message_limit INTO _limit FROM public.mend_settings WHERE org_id=_org;
  IF _limit IS NULL THEN RAISE EXCEPTION 'Mend is not configured'; END IF;
  INSERT INTO public.mend_daily_usage(org_id,user_id,usage_date,message_count) VALUES(_org,auth.uid(),current_date,1)
  ON CONFLICT(org_id,user_id,usage_date) DO UPDATE SET message_count=public.mend_daily_usage.message_count+1
  RETURNING message_count INTO _count;
  IF _count > _limit THEN
    UPDATE public.mend_daily_usage SET message_count=_limit WHERE org_id=_org AND user_id=auth.uid() AND usage_date=current_date;
    RAISE EXCEPTION 'Daily Mend message limit reached';
  END IF;
  RETURN _count;
END $$;
REVOKE ALL ON FUNCTION public.mend_consume_daily_message(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.mend_consume_daily_message(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.match_mend_chunks(_org uuid,_embedding vector(3072),_count integer DEFAULT 8) RETURNS TABLE(id uuid,source_id uuid,content text,similarity double precision) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT c.id,c.source_id,c.content,(1-(c.embedding::halfvec(3072) <=> _embedding::halfvec(3072)))::double precision FROM public.mend_chunks c JOIN public.mend_sources s ON s.id=c.source_id WHERE c.org_id=_org AND s.status='indexed' ORDER BY c.embedding::halfvec(3072) <=> _embedding::halfvec(3072) LIMIT LEAST(GREATEST(_count,1),20)
$$;
REVOKE ALL ON FUNCTION public.match_mend_chunks(uuid,vector,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.match_mend_chunks(uuid,vector,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.mend_admin_usage(_org uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.is_org_admin(auth.uid(),_org) THEN jsonb_build_object(
    'threads',(SELECT count(*) FROM public.mend_threads WHERE org_id=_org),
    'members',(SELECT count(DISTINCT user_id) FROM public.mend_threads WHERE org_id=_org),
    'messages',(SELECT count(*) FROM public.mend_messages WHERE org_id=_org AND role='user'),
    'positive',(SELECT count(*) FROM public.mend_feedback WHERE org_id=_org AND value=1),
    'negative',(SELECT count(*) FROM public.mend_feedback WHERE org_id=_org AND value=-1),
    'top_sources',(SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM (SELECT s.id,s.title,count(*) AS uses FROM public.mend_messages m CROSS JOIN LATERAL jsonb_array_elements(m.sources) j JOIN public.mend_sources s ON s.id=(j->>'sourceId')::uuid WHERE m.org_id=_org GROUP BY s.id,s.title ORDER BY uses DESC LIMIT 10) x)
  ) ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public.mend_admin_usage(uuid) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.mend_admin_usage(uuid) TO authenticated;
