CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- ===== A. Offers =====
ALTER TABLE public.products ADD COLUMN includes_all_courses boolean NOT NULL DEFAULT false;

CREATE TABLE public.program_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('support_group','workshop','intensive')),
  format text,
  description text,
  schedule_text text,
  next_starts_at timestamptz,
  join_url text,
  location text,
  position int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.product_events (
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.program_events(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, event_id)
);
-- join_url is deliberately not column-granted: read it only via event_join_urls().
GRANT SELECT (id, org_id, title, kind, format, description, schedule_text, next_starts_at, location, position, published, created_at) ON public.program_events TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.program_events TO authenticated;
GRANT ALL ON public.program_events TO service_role;
GRANT SELECT, INSERT, DELETE ON public.product_events TO authenticated;
GRANT ALL ON public.product_events TO service_role;
ALTER TABLE public.program_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_event_access(_uid uuid, _event uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.program_events ev where ev.id = _event and (
    public.is_org_admin(_uid, ev.org_id)
    or (ev.published and public.is_org_member(_uid, ev.org_id) and exists (
      select 1 from public.product_events pe join public.member_entitlements e on e.product_id = pe.product_id
      where pe.event_id = ev.id and e.user_id = _uid and e.status = 'active'))))
$$;
CREATE OR REPLACE FUNCTION public.event_join_urls() RETURNS TABLE(event_id uuid, join_url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select ev.id, ev.join_url from public.program_events ev where ev.join_url is not null and public.has_event_access(auth.uid(), ev.id)
$$;
REVOKE ALL ON FUNCTION public.event_join_urls() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.event_join_urls() TO authenticated;

CREATE POLICY "events read" ON public.program_events FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR (published AND public.is_org_member(auth.uid(), org_id)));
CREATE POLICY "events admin insert" ON public.program_events FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "events admin update" ON public.program_events FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "events admin delete" ON public.program_events FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product events read" ON public.product_events FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product events admin insert" ON public.product_events FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "product events admin delete" ON public.product_events FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.enforce_product_events_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not exists (select 1 from public.products where id = new.product_id and org_id = new.org_id) then raise exception 'product does not belong to organization'; end if;
  if not exists (select 1 from public.program_events where id = new.event_id and org_id = new.org_id) then raise exception 'event does not belong to organization'; end if;
  return new;
end $$;
CREATE TRIGGER product_events_org BEFORE INSERT OR UPDATE ON public.product_events FOR EACH ROW EXECUTE FUNCTION public.enforce_product_events_org();

CREATE OR REPLACE FUNCTION public.has_course_access(_uid uuid, _course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.course_enrollments
    where user_id = _uid and course_id = _course and access_status = 'active')
  or exists (select 1 from public.product_courses pc
    join public.member_entitlements e on e.product_id = pc.product_id
    where pc.course_id = _course and e.user_id = _uid and e.status = 'active')
  or exists (select 1 from public.courses c
    join public.products p on p.org_id = c.org_id and p.includes_all_courses
    join public.member_entitlements e on e.product_id = p.id
    where c.id = _course and e.user_id = _uid and e.status = 'active')
$$;

-- ===== B. Scheduling =====
ALTER TABLE public.therapists
  ADD COLUMN is_mock boolean NOT NULL DEFAULT false,
  ADD COLUMN timezone text NOT NULL DEFAULT 'America/New_York',
  ADD COLUMN session_minutes int NOT NULL DEFAULT 60 CHECK (session_minutes BETWEEN 15 AND 240),
  ADD COLUMN buffer_minutes int NOT NULL DEFAULT 15 CHECK (buffer_minutes BETWEEN 0 AND 120),
  ADD COLUMN min_notice_hours int NOT NULL DEFAULT 24 CHECK (min_notice_hours >= 0),
  ADD COLUMN max_days_out int NOT NULL DEFAULT 60 CHECK (max_days_out BETWEEN 1 AND 365),
  ADD COLUMN weekly_hours jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.therapists.weekly_hours IS 'ISO weekday "1".."7" -> [["09:00","17:00"], ...] in therapist timezone';

CREATE TABLE public.therapist_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  therapist_id uuid NOT NULL REFERENCES public.therapists(id) ON DELETE CASCADE,
  date date NOT NULL,
  hours jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (therapist_id, date)
);
COMMENT ON COLUMN public.therapist_overrides.hours IS 'Replaces weekly hours for that date; [] = time off';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.therapist_overrides TO authenticated;
GRANT ALL ON public.therapist_overrides TO service_role;
ALTER TABLE public.therapist_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "overrides read" ON public.therapist_overrides FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR public.is_therapist(auth.uid(), therapist_id));
CREATE POLICY "overrides admin write" ON public.therapist_overrides FOR ALL TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

ALTER TABLE public.session_types ADD COLUMN price_cents int NOT NULL DEFAULT 0 CHECK (price_cents >= 0);

ALTER TABLE public.sessions ALTER COLUMN ghl_appointment_id SET DEFAULT ('portal-' || gen_random_uuid()::text);
ALTER TABLE public.sessions
  ADD COLUMN provider text NOT NULL DEFAULT 'ghl' CHECK (provider IN ('ghl','simulated')),
  ADD COLUMN is_test boolean NOT NULL DEFAULT false,
  ADD COLUMN session_price_cents int,
  ADD COLUMN therapist_pct numeric(5,2),
  ADD COLUMN therapist_amount_cents int,
  ADD COLUMN hbt_amount_cents int,
  ADD COLUMN completed_at timestamptz,
  ADD COLUMN paid_payment_id uuid;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_no_double_booking EXCLUDE USING gist (
  therapist_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&
) WHERE (status IN ('booked','confirmed') AND ends_at IS NOT NULL AND therapist_id IS NOT NULL);

ALTER TABLE public.session_credit_ledger ADD COLUMN is_test boolean NOT NULL DEFAULT false;

CREATE POLICY "therapist reads own clients" ON public.profiles FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.sessions s WHERE s.member_user_id = profiles.id AND public.is_therapist(auth.uid(), s.therapist_id)));

-- Booking transaction: credit check + insert + debit. Overlaps rejected by the exclusion constraint.
CREATE OR REPLACE FUNCTION public.book_session_tx(_org uuid, _user uuid, _therapist uuid, _type uuid, _starts timestamptz, _ends timestamptz, _provider text, _consume boolean, _is_test boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid; _bal int;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  if _consume then
    select coalesce(sum(delta),0) into _bal from public.session_credit_ledger where org_id = _org and user_id = _user;
    if _bal < 1 then raise exception 'NO_CREDITS'; end if;
  end if;
  insert into public.sessions(org_id, member_user_id, therapist_id, session_type_id, starts_at, ends_at, status, source, provider, is_test)
  values (_org, _user, _therapist, _type, _starts, _ends, 'booked', 'portal', _provider, _is_test) returning id into _id;
  if _consume then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, dedupe_key, is_test)
    values (_org, _user, -1, 'session_booked', _id, 'book:' || _id, _is_test);
  end if;
  return _id;
end $$;

CREATE OR REPLACE FUNCTION public.cancel_session_tx(_session uuid, _refund boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare s public.sessions; _refunded boolean := false;
begin
  select * into s from public.sessions where id = _session for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if s.status = 'cancelled' then return false; end if;
  update public.sessions set status = 'cancelled', updated_at = now() where id = _session;
  if _refund and s.member_user_id is not null and exists (select 1 from public.session_credit_ledger where dedupe_key = 'book:' || _session) then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, dedupe_key, is_test)
    values (s.org_id, s.member_user_id, 1, 'session_cancel_refund', _session, 'refund:' || _session, s.is_test)
    on conflict (dedupe_key) do nothing;
    _refunded := found;
  end if;
  return _refunded;
end $$;
REVOKE ALL ON FUNCTION public.book_session_tx(uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.cancel_session_tx(uuid,boolean) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_session_tx(uuid,uuid,uuid,uuid,timestamptz,timestamptz,text,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_session_tx(uuid,boolean) TO service_role;

-- Therapists mark their own sessions completed / no-show.
CREATE OR REPLACE FUNCTION public.therapist_set_status(_session uuid, _status public.session_status) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare s public.sessions;
begin
  if _status NOT IN ('completed','no_show') then raise exception 'Not allowed'; end if;
  select * into s from public.sessions where id = _session;
  if not found or not public.is_therapist(auth.uid(), s.therapist_id) then raise exception 'Forbidden'; end if;
  if s.starts_at > now() then raise exception 'Session has not started yet'; end if;
  update public.sessions set status = _status, updated_at = now() where id = _session;
end $$;
REVOKE ALL ON FUNCTION public.therapist_set_status(uuid, public.session_status) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.therapist_set_status(uuid, public.session_status) TO authenticated;

-- ===== C. Payroll =====
ALTER TABLE public.therapist_rates ALTER COLUMN amount SET DEFAULT 0;
ALTER TABLE public.therapist_rates ADD COLUMN therapist_pct numeric(5,2) NOT NULL DEFAULT 60.00 CHECK (therapist_pct BETWEEN 0 AND 100);
COMMENT ON COLUMN public.therapist_rates.amount IS 'DEPRECATED: payroll uses therapist_pct split';
COMMENT ON COLUMN public.therapist_rates.rate_type IS 'DEPRECATED: payroll uses therapist_pct split';

CREATE TABLE public.payroll_settings (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_anchor date NOT NULL DEFAULT '2026-09-28',
  period_days int NOT NULL DEFAULT 14 CHECK (period_days BETWEEN 1 AND 62),
  timezone text NOT NULL DEFAULT 'America/New_York',
  default_therapist_pct numeric(5,2) NOT NULL DEFAULT 60.00 CHECK (default_therapist_pct BETWEEN 0 AND 100),
  pay_no_shows boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.payroll_settings TO authenticated;
GRANT ALL ON public.payroll_settings TO service_role;
ALTER TABLE public.payroll_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payroll settings read" ON public.payroll_settings FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "payroll settings admin insert" ON public.payroll_settings FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "payroll settings admin update" ON public.payroll_settings FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

CREATE TABLE public.payroll_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  therapist_id uuid NOT NULL REFERENCES public.therapists(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  paid_on date NOT NULL,
  reference text,
  therapist_amount_cents int NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.payroll_payments TO authenticated;
GRANT ALL ON public.payroll_payments TO service_role;
ALTER TABLE public.payroll_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payments read" ON public.payroll_payments FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR public.is_therapist(auth.uid(), therapist_id));
ALTER TABLE public.sessions ADD CONSTRAINT sessions_paid_payment_fk FOREIGN KEY (paid_payment_id) REFERENCES public.payroll_payments(id) ON DELETE SET NULL;

-- Snapshot pay at completion; snapshot is immutable afterwards. Paid sessions are locked.
CREATE OR REPLACE FUNCTION public.sessions_payroll_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _price int; _pct numeric;
begin
  if tg_op = 'DELETE' then
    if old.paid_payment_id is not null then raise exception 'SESSION_LOCKED: session is in a paid payroll period'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.paid_payment_id is not null and new.paid_payment_id is not distinct from old.paid_payment_id then
      raise exception 'SESSION_LOCKED: session is in a paid payroll period';
    end if;
    if old.session_price_cents is not null then
      new.session_price_cents := old.session_price_cents; new.therapist_pct := old.therapist_pct;
      new.therapist_amount_cents := old.therapist_amount_cents; new.hbt_amount_cents := old.hbt_amount_cents;
    end if;
  end if;
  if new.status in ('completed','no_show') and new.session_price_cents is null then
    select coalesce(price_cents, 0) into _price from public.session_types where id = new.session_type_id;
    select r.therapist_pct into _pct from public.therapist_rates r
      where r.therapist_id = new.therapist_id and r.effective_from <= (new.starts_at at time zone 'America/New_York')::date
      order by r.effective_from desc, r.created_at desc limit 1;
    if _pct is null then select default_therapist_pct into _pct from public.payroll_settings where org_id = new.org_id; end if;
    _price := coalesce(_price, 0); _pct := coalesce(_pct, 60);
    new.session_price_cents := _price;
    new.therapist_pct := _pct;
    new.therapist_amount_cents := round(_price * _pct / 100.0)::int;
    new.hbt_amount_cents := _price - round(_price * _pct / 100.0)::int;
  end if;
  if new.status = 'completed' and new.completed_at is null then new.completed_at := now(); end if;
  return new;
end $$;
CREATE TRIGGER sessions_payroll_guard BEFORE INSERT OR UPDATE OR DELETE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.sessions_payroll_guard();

CREATE OR REPLACE FUNCTION public.mark_period_paid(_therapist uuid, _from timestamptz, _to timestamptz, _period_start date, _period_end date, _paid_on date, _reference text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _org uuid; _id uuid; _pay boolean; _sum int;
begin
  select org_id into _org from public.therapists where id = _therapist;
  if _org is null or not public.is_org_admin(auth.uid(), _org) then raise exception 'Forbidden'; end if;
  select coalesce((select pay_no_shows from public.payroll_settings where org_id = _org), false) into _pay;
  insert into public.payroll_payments(org_id, therapist_id, period_start, period_end, paid_on, reference, created_by)
  values (_org, _therapist, _period_start, _period_end, coalesce(_paid_on, current_date), nullif(_reference, ''), auth.uid()) returning id into _id;
  update public.sessions set paid_payment_id = _id
    where therapist_id = _therapist and starts_at >= _from and starts_at < _to and paid_payment_id is null
      and (status = 'completed' or (_pay and status = 'no_show'));
  select coalesce(sum(therapist_amount_cents),0) into _sum from public.sessions where paid_payment_id = _id;
  update public.payroll_payments set therapist_amount_cents = _sum where id = _id;
  return _id;
end $$;
CREATE OR REPLACE FUNCTION public.reopen_payroll_payment(_payment uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _org uuid;
begin
  select org_id into _org from public.payroll_payments where id = _payment;
  if _org is null or not public.is_org_admin(auth.uid(), _org) then raise exception 'Forbidden'; end if;
  delete from public.payroll_payments where id = _payment;
end $$;
REVOKE ALL ON FUNCTION public.mark_period_paid(uuid,timestamptz,timestamptz,date,date,date,text) FROM public, anon;
REVOKE ALL ON FUNCTION public.reopen_payroll_payment(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_period_paid(uuid,timestamptz,timestamptz,date,date,date,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_payroll_payment(uuid) TO authenticated;

-- Outbound session events (single source for portal + GHL mirror). Test data never leaves the portal.
CREATE OR REPLACE FUNCTION public.sessions_ghl_events() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _ev text; _dedupe text;
begin
  if new.is_test or new.member_user_id is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.status in ('booked','confirmed') then _ev := 'session_booked'; _dedupe := 'session_booked:' || new.id; end if;
  elsif new.status is distinct from old.status and new.status in ('cancelled','completed','no_show') then
    _ev := 'session_' || case new.status when 'cancelled' then 'cancelled' when 'completed' then 'completed' else 'no_show' end;
    _dedupe := _ev || ':' || new.id;
  elsif new.starts_at is distinct from old.starts_at and new.status in ('booked','confirmed') then
    _ev := 'session_rescheduled'; _dedupe := null;
  end if;
  if _ev is not null then
    perform public.enqueue_ghl_event(new.org_id, new.member_user_id, _ev, jsonb_build_object('session', new.id, 'starts_at', new.starts_at), _dedupe);
  end if;
  return new;
end $$;
CREATE TRIGGER sessions_ghl_events AFTER INSERT OR UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.sessions_ghl_events();

CREATE OR REPLACE FUNCTION public.delete_test_data(_org uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _n int;
begin
  if not public.is_org_admin(auth.uid(), _org) then raise exception 'Forbidden'; end if;
  update public.sessions set paid_payment_id = null where org_id = _org and is_test and paid_payment_id is not null;
  delete from public.payroll_payments p where p.org_id = _org and not exists (select 1 from public.sessions s where s.paid_payment_id = p.id)
    and p.therapist_id in (select id from public.therapists where is_mock);
  delete from public.session_credit_ledger where org_id = _org and is_test;
  delete from public.sessions where org_id = _org and is_test;
  get diagnostics _n = row_count;
  return _n;
end $$;
REVOKE ALL ON FUNCTION public.delete_test_data(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_test_data(uuid) TO authenticated;