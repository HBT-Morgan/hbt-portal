
CREATE TABLE public.ghl_connections (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  location_id text NOT NULL,
  token_ciphertext text,
  token_last4 text,
  connected_at timestamptz,
  last_verified_at timestamptz,
  last_verify_result jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.ghl_connections FROM anon, authenticated;
GRANT ALL ON public.ghl_connections TO service_role;
ALTER TABLE public.ghl_connections ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.integration_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  type text NOT NULL,
  email text,
  status text NOT NULL CHECK (status IN ('success','error','skipped')),
  http_status int,
  error text,
  duration_ms int,
  outbox_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX integration_logs_org_idx ON public.integration_logs(org_id, created_at DESC);
GRANT SELECT ON public.integration_logs TO authenticated;
GRANT ALL ON public.integration_logs TO service_role;
ALTER TABLE public.integration_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "logs admin read" ON public.integration_logs FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.ghl_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid,
  event text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','dead')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX ghl_outbox_due_idx ON public.ghl_outbox(status, next_attempt_at);
GRANT SELECT ON public.ghl_outbox TO authenticated;
GRANT ALL ON public.ghl_outbox TO service_role;
ALTER TABLE public.ghl_outbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "outbox admin read" ON public.ghl_outbox FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.enqueue_ghl_event(_org uuid, _user uuid, _event text, _payload jsonb, _dedupe text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  insert into public.ghl_outbox(org_id, user_id, event, payload, dedupe_key)
  values (_org, _user, _event, coalesce(_payload,'{}'::jsonb), _dedupe)
  on conflict (dedupe_key) do nothing
$$;
REVOKE ALL ON FUNCTION public.enqueue_ghl_event(uuid,uuid,text,jsonb,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_ghl_event(uuid,uuid,text,jsonb,text) TO service_role;

CREATE TABLE public.ghl_event_mappings (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event text NOT NULL,
  add_tags text[] NOT NULL DEFAULT '{}',
  remove_tags text[] NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, event)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ghl_event_mappings TO authenticated;
GRANT ALL ON public.ghl_event_mappings TO service_role;
ALTER TABLE public.ghl_event_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "mappings admin all" ON public.ghl_event_mappings FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

INSERT INTO public.ghl_event_mappings(org_id, event, add_tags)
SELECT o.id, e.event, e.tags FROM public.organizations o
CROSS JOIN (VALUES
  ('portal_account_activated', ARRAY['portal: activated']),
  ('course_started', ARRAY['portal: started {course}']),
  ('course_completed', ARRAY['portal: completed {course}']),
  ('lesson_completed', ARRAY[]::text[]),
  ('download_accessed', ARRAY['portal: downloaded {collection}']),
  ('session_booked', ARRAY[]::text[]),
  ('session_completed', ARRAY[]::text[]),
  ('session_no_show', ARRAY[]::text[])
) AS e(event, tags)
WHERE o.slug = 'healing-broken-trust'
ON CONFLICT DO NOTHING;

CREATE TABLE public.webhook_receipts (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, event_id)
);
REVOKE ALL ON public.webhook_receipts FROM anon, authenticated;
GRANT ALL ON public.webhook_receipts TO service_role;
ALTER TABLE public.webhook_receipts ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  hits int NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);
REVOKE ALL ON public.rate_limits FROM anon, authenticated;
GRANT ALL ON public.rate_limits TO service_role;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.hit_rate_limit(_key text, _limit int, _window_seconds int)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / _window_seconds) * _window_seconds); n int;
begin
  insert into public.rate_limits(key, window_start, hits) values (_key, w, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into n;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  return n <= _limit;
end $$;
REVOKE ALL ON FUNCTION public.hit_rate_limit(text,int,int) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_rate_limit(text,int,int) TO service_role;

CREATE TYPE public.session_status AS ENUM ('booked','confirmed','completed','no_show','cancelled');
CREATE TYPE public.rate_type AS ENUM ('per_session','per_hour');

CREATE TABLE public.therapists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid,
  display_name text NOT NULL,
  email text,
  ghl_user_id text,
  ghl_calendar_id text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id),
  UNIQUE (org_id, ghl_user_id)
);
CREATE TABLE public.session_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  duration_minutes int NOT NULL DEFAULT 50 CHECK (duration_minutes > 0),
  ghl_calendar_id text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  ghl_appointment_id text NOT NULL UNIQUE,
  member_user_id uuid,
  ghl_contact_id text,
  therapist_id uuid REFERENCES public.therapists(id) ON DELETE SET NULL,
  session_type_id uuid REFERENCES public.session_types(id) ON DELETE SET NULL,
  ghl_calendar_id text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  status public.session_status NOT NULL DEFAULT 'booked',
  source text NOT NULL DEFAULT 'ghl',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_member_idx ON public.sessions(member_user_id, starts_at);
CREATE INDEX sessions_therapist_idx ON public.sessions(therapist_id, starts_at);
CREATE TABLE public.therapist_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  therapist_id uuid NOT NULL REFERENCES public.therapists(id) ON DELETE CASCADE,
  session_type_id uuid REFERENCES public.session_types(id) ON DELETE CASCADE,
  rate_type public.rate_type NOT NULL DEFAULT 'per_session',
  amount numeric(10,2) NOT NULL CHECK (amount >= 0),
  effective_from date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.session_credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  delta int NOT NULL,
  reason text NOT NULL,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  session_id uuid REFERENCES public.sessions(id) ON DELETE SET NULL,
  dedupe_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX credit_ledger_user_idx ON public.session_credit_ledger(org_id, user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.therapists, public.session_types, public.sessions, public.therapist_rates TO authenticated;
GRANT SELECT, INSERT ON public.session_credit_ledger TO authenticated;
GRANT ALL ON public.therapists, public.session_types, public.sessions, public.therapist_rates, public.session_credit_ledger TO service_role;
ALTER TABLE public.therapists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.therapist_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_credit_ledger ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_therapist(_uid uuid, _therapist uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.therapists where id = _therapist and user_id = _uid and active)
$$;

CREATE POLICY "therapists read" ON public.therapists FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "therapists admin write" ON public.therapists FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "session types read" ON public.session_types FOR SELECT TO authenticated
  USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "session types admin write" ON public.session_types FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "sessions read" ON public.sessions FOR SELECT TO authenticated
  USING (member_user_id = auth.uid() OR public.is_therapist(auth.uid(), therapist_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "sessions admin write" ON public.sessions FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "rates admin only" ON public.therapist_rates FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "ledger read" ON public.session_credit_ledger FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "ledger admin insert" ON public.session_credit_ledger FOR INSERT TO authenticated
  WITH CHECK (public.is_org_admin(auth.uid(), org_id) AND public.is_org_member(user_id, org_id));

CREATE OR REPLACE FUNCTION public.session_credit_balance(_org uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select coalesce(sum(delta),0)::int from public.session_credit_ledger where org_id = _org and user_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.session_credit_balance(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.session_credit_balance(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_session_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if new.therapist_id is not null and not exists (select 1 from public.therapists where id = new.therapist_id and org_id = new.org_id) then raise exception 'therapist org mismatch'; end if;
  if new.session_type_id is not null and not exists (select 1 from public.session_types where id = new.session_type_id and org_id = new.org_id) then raise exception 'session type org mismatch'; end if;
  return new;
end $$;
CREATE TRIGGER sessions_org BEFORE INSERT OR UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.enforce_session_org();
CREATE TRIGGER therapist_rates_org BEFORE INSERT OR UPDATE ON public.therapist_rates FOR EACH ROW EXECUTE FUNCTION public.enforce_session_org();

-- ===== Portal events → outbox =====
CREATE OR REPLACE FUNCTION public.progress_ghl_events() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare c record; l record; total int; done int;
begin
  select slug, title into c from public.courses where id = new.course_id;
  if tg_op = 'INSERT' then
    perform public.enqueue_ghl_event(new.org_id, new.user_id, 'course_started',
      jsonb_build_object('course', c.slug, 'course_title', c.title), 'course_started:' || new.user_id || ':' || new.course_id);
  end if;
  if new.completed_at is not null and (tg_op = 'INSERT' or old.completed_at is null) then
    select title into l from public.lessons where id = new.lesson_id;
    perform public.enqueue_ghl_event(new.org_id, new.user_id, 'lesson_completed',
      jsonb_build_object('course', c.slug, 'course_title', c.title, 'lesson', l.title), 'lesson_completed:' || new.user_id || ':' || new.lesson_id);
    select count(*) into total from public.lessons where course_id = new.course_id and status = 'published';
    select count(*) into done from public.lesson_progress p join public.lessons x on x.id = p.lesson_id
      where p.course_id = new.course_id and p.user_id = new.user_id and p.completed_at is not null and x.status = 'published';
    if total > 0 and done >= total then
      perform public.enqueue_ghl_event(new.org_id, new.user_id, 'course_completed',
        jsonb_build_object('course', c.slug, 'course_title', c.title), 'course_completed:' || new.user_id || ':' || new.course_id);
    end if;
  end if;
  return new;
end $$;
CREATE TRIGGER lesson_progress_ghl AFTER INSERT OR UPDATE ON public.lesson_progress FOR EACH ROW EXECUTE FUNCTION public.progress_ghl_events();

CREATE OR REPLACE FUNCTION public.record_download_access(_file uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare f record;
begin
  select df.id, df.org_id, df.collection_id, df.title, dc.title as ctitle into f
    from public.download_files df join public.download_collections dc on dc.id = df.collection_id where df.id = _file;
  if f.id is null or not public.has_collection_access(auth.uid(), f.collection_id) then raise exception 'forbidden'; end if;
  perform public.enqueue_ghl_event(f.org_id, auth.uid(), 'download_accessed',
    jsonb_build_object('collection', f.ctitle, 'file', f.title), 'download:' || auth.uid() || ':' || _file || ':' || current_date);
end $$;
REVOKE ALL ON FUNCTION public.record_download_access(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_download_access(uuid) TO authenticated;
