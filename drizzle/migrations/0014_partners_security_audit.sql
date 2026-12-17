-- Partner login state
ALTER TABLE public.therapists ADD COLUMN IF NOT EXISTS invite_status text NOT NULL DEFAULT 'not_invited';
ALTER TABLE public.therapists ADD COLUMN IF NOT EXISTS invited_at timestamptz;

CREATE POLICY "partner reads own therapist row" ON public.therapists FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.is_partner(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.therapists where user_id = _uid and active)
$$;

-- Minimum-necessary: partners no longer read client profiles directly
DROP POLICY IF EXISTS "therapist reads own clients" ON public.profiles;

-- Audit log (append-only)
CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organizations(id),
  actor_id uuid,
  actor_role text,
  action text NOT NULL,
  record_type text,
  record_id text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_idx ON public.audit_log (created_at DESC);
CREATE INDEX audit_log_action_idx ON public.audit_log (action);
GRANT SELECT ON public.audit_log TO authenticated;
GRANT SELECT, INSERT ON public.audit_log TO service_role;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read audit" ON public.audit_log FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR public.is_super_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
begin raise exception 'audit_log is append-only'; end $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.audit_log_immutable();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON public.audit_log FOR EACH STATEMENT EXECUTE FUNCTION public.audit_log_immutable();

CREATE OR REPLACE FUNCTION public.audit_role(_uid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select case when _uid is null then 'system'
    when public.is_super_admin(_uid) then 'admin'
    when exists(select 1 from public.org_members where user_id=_uid and role='client_admin') then 'admin'
    when public.is_partner(_uid) then 'partner'
    else 'member' end
$$;

-- DB-side audit for data changes (actor from JWT; null = system/webhook)
CREATE OR REPLACE FUNCTION public.audit_row_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _act text; _org uuid; _id text; _meta jsonb := '{}'::jsonb;
begin
  if TG_TABLE_NAME = 'sessions' then
    _org := NEW.org_id; _id := NEW.id::text;
    if TG_OP = 'INSERT' then _act := 'session.create';
    elsif NEW.status is distinct from OLD.status then _act := 'session.status'; _meta := jsonb_build_object('from', OLD.status, 'to', NEW.status);
    elsif NEW.starts_at is distinct from OLD.starts_at then _act := 'session.reschedule';
    else return NEW; end if;
  elsif TG_TABLE_NAME = 'session_credit_ledger' then
    _org := NEW.org_id; _id := NEW.user_id::text; _act := 'credits.adjust'; _meta := jsonb_build_object('delta', NEW.delta, 'reason', split_part(NEW.reason, ':', 1));
  elsif TG_TABLE_NAME = 'member_entitlements' then
    _org := NEW.org_id; _id := NEW.user_id::text;
    if TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status then return NEW; end if;
    _act := case when NEW.status = 'active' then 'entitlement.grant' else 'entitlement.revoke' end; _meta := jsonb_build_object('product_id', NEW.product_id, 'source', NEW.source);
  elsif TG_TABLE_NAME = 'course_enrollments' then
    _org := NEW.org_id; _id := NEW.user_id::text;
    if TG_OP = 'UPDATE' and NEW.access_status is not distinct from OLD.access_status then return NEW; end if;
    _act := case when NEW.access_status = 'active' then 'entitlement.grant' else 'entitlement.revoke' end; _meta := jsonb_build_object('course_id', NEW.course_id);
  elsif TG_TABLE_NAME = 'org_members' then
    _org := NEW.org_id; _id := NEW.user_id::text;
    if TG_OP = 'UPDATE' and NEW.role is not distinct from OLD.role then return NEW; end if;
    _act := 'role.change'; _meta := jsonb_build_object('role', NEW.role);
  elsif TG_TABLE_NAME = 'payroll_payments' then
    _org := NEW.org_id; _id := NEW.id::text; _act := 'payroll.mark_paid'; _meta := jsonb_build_object('therapist_id', NEW.therapist_id);
  elsif TG_TABLE_NAME = 'therapists' then
    _org := NEW.org_id; _id := NEW.id::text;
    if TG_OP = 'UPDATE' and NEW.active is distinct from OLD.active then _act := case when NEW.active then 'partner.reactivate' else 'partner.deactivate' end;
    elsif TG_OP = 'UPDATE' and (NEW.weekly_hours is distinct from OLD.weekly_hours or NEW.timezone is distinct from OLD.timezone) then _act := 'partner.availability';
    else return NEW; end if;
  else return NEW; end if;
  insert into public.audit_log(org_id, actor_id, actor_role, action, record_type, record_id, meta)
  values (_org, auth.uid(), public.audit_role(auth.uid()), _act, TG_TABLE_NAME, _id, _meta);
  return NEW;
end $$;

CREATE TRIGGER audit_sessions AFTER INSERT OR UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_ledger AFTER INSERT ON public.session_credit_ledger FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_entitlements AFTER INSERT OR UPDATE ON public.member_entitlements FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_enrollments AFTER INSERT OR UPDATE ON public.course_enrollments FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_org_members AFTER INSERT OR UPDATE ON public.org_members FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_payroll AFTER INSERT ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_therapists AFTER UPDATE ON public.therapists FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();

-- Security settings
CREATE TABLE public.security_settings (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  idle_minutes_staff integer NOT NULL DEFAULT 15,
  idle_minutes_member integer NOT NULL DEFAULT 30,
  absolute_session_hours integer NOT NULL DEFAULT 12,
  mend_retention_days integer NOT NULL DEFAULT 90,
  show_hipaa_badge boolean NOT NULL DEFAULT false,
  npp_url text,
  last_audit_export_at timestamptz,
  last_linter_check_at timestamptz,
  linter_open_findings integer,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.security_settings TO authenticated;
GRANT ALL ON public.security_settings TO service_role;
ALTER TABLE public.security_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "security settings read" ON public.security_settings FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id) OR public.is_partner(auth.uid()));
CREATE POLICY "security settings admin update" ON public.security_settings FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id) AND idle_minutes_staff BETWEEN 5 AND 15 AND idle_minutes_member BETWEEN 5 AND 30 AND mend_retention_days BETWEEN 1 AND 3650 AND (show_hipaa_badge = false OR npp_url ~ '^https://'));
INSERT INTO public.security_settings(org_id) SELECT id FROM public.organizations WHERE slug = 'healing-broken-trust' ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.public_trust_settings() RETURNS TABLE(show_hipaa_badge boolean, npp_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select s.show_hipaa_badge, case when s.show_hipaa_badge then s.npp_url end
  from public.security_settings s join public.organizations o on o.id = s.org_id where o.slug = 'healing-broken-trust'
$$;
GRANT EXECUTE ON FUNCTION public.public_trust_settings() TO anon, authenticated;

-- Sign-in attempt tracking (server-only)
CREATE TABLE public.auth_attempts (
  email text PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_failure_at timestamptz
);
GRANT ALL ON public.auth_attempts TO service_role;
ALTER TABLE public.auth_attempts ENABLE ROW LEVEL SECURITY;

-- MFA recovery codes (hashed, server-only)
CREATE TABLE public.mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mfa_recovery_user_idx ON public.mfa_recovery_codes(user_id);
GRANT ALL ON public.mfa_recovery_codes TO service_role;
ALTER TABLE public.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;

-- Account deletion requests
CREATE TABLE public.deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  requested_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid
);
GRANT SELECT, INSERT ON public.deletion_requests TO authenticated;
GRANT ALL ON public.deletion_requests TO service_role;
ALTER TABLE public.deletion_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own or admin read deletion" ON public.deletion_requests FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "request own deletion" ON public.deletion_requests FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND status = 'pending' AND public.is_org_member(auth.uid(), org_id));

-- Partner-scoped session list: minimum necessary client info
CREATE OR REPLACE FUNCTION public.partner_sessions(_from timestamptz, _to timestamptz)
RETURNS TABLE(id uuid, starts_at timestamptz, ends_at timestamptz, status session_status, session_type text, client_name text, client_email text, join_url text, is_test boolean, paid boolean, therapist_amount_cents integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select s.id, s.starts_at, s.ends_at, s.status, st.name,
    nullif(trim(coalesce(p.first_name,'') || ' ' || coalesce(left(p.last_name,1) || '.','')), ''),
    p.email, coalesce(s.join_url, tl.meeting_url), s.is_test, s.paid_payment_id is not null, s.therapist_amount_cents
  from public.sessions s
  join public.therapists t on t.id = s.therapist_id and t.user_id = auth.uid() and t.active
  left join public.session_types st on st.id = s.session_type_id
  left join public.profiles p on p.id = s.member_user_id
  left join public.therapist_links tl on tl.therapist_id = t.id
  where s.starts_at >= _from and s.starts_at < _to
  order by s.starts_at
$$;
GRANT EXECUTE ON FUNCTION public.partner_sessions(timestamptz, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.partner_update_availability(_weekly jsonb, _tz text, _meeting_url text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare t public.therapists;
begin
  select * into t from public.therapists where user_id = auth.uid() and active;
  if not found then raise exception 'Forbidden'; end if;
  if _meeting_url is not null and _meeting_url <> '' and _meeting_url !~ '^https://' then raise exception 'Meeting link must start with https://'; end if;
  update public.therapists set weekly_hours = coalesce(_weekly, weekly_hours), timezone = coalesce(nullif(_tz,''), timezone), updated_at = now() where id = t.id;
  insert into public.therapist_links(therapist_id, org_id, meeting_url, updated_at) values (t.id, t.org_id, nullif(_meeting_url,''), now())
    on conflict (therapist_id) do update set meeting_url = excluded.meeting_url, updated_at = now();
end $$;
GRANT EXECUTE ON FUNCTION public.partner_update_availability(jsonb, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.partner_set_time_off(_date date, _off boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare t public.therapists;
begin
  select * into t from public.therapists where user_id = auth.uid() and active;
  if not found then raise exception 'Forbidden'; end if;
  delete from public.therapist_overrides where therapist_id = t.id and date = _date;
  if _off then insert into public.therapist_overrides(org_id, therapist_id, date, hours) values (t.org_id, t.id, _date, '[]'::jsonb); end if;
end $$;
GRANT EXECUTE ON FUNCTION public.partner_set_time_off(date, boolean) TO authenticated;

-- Mend Chat retention
CREATE OR REPLACE FUNCTION public.mend_retention_cleanup() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare n integer;
begin
  with d as (
    delete from public.mend_threads t using public.security_settings s
    where s.org_id = t.org_id and t.updated_at < now() - make_interval(days => s.mend_retention_days)
    returning t.id, t.org_id)
  select count(*) into n from d;
  if n > 0 then insert into public.audit_log(actor_role, action, record_type, meta) values ('system', 'mend.retention_cleanup', 'mend_threads', jsonb_build_object('rows', n)); end if;
  return n;
end $$;
REVOKE EXECUTE ON FUNCTION public.mend_retention_cleanup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mend_retention_cleanup() TO service_role;

UPDATE public.therapists SET invite_status = 'not_invited' WHERE is_mock;