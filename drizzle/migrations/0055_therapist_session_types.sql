CREATE TABLE public.therapist_session_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  therapist_id uuid NOT NULL REFERENCES public.therapists(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  minutes integer NOT NULL CHECK (minutes BETWEEN 15 AND 1440),
  price_cents integer CHECK (price_cents IS NULL OR price_cents >= 0),
  price_confirmed boolean NOT NULL DEFAULT true,
  bundle_sizes integer[] NOT NULL DEFAULT '{}',
  bundle_discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (bundle_discount_pct >= 0 AND bundle_discount_pct < 100),
  ghl_calendar_id text,
  booking_mode text NOT NULL DEFAULT 'self_serve' CHECK (booking_mode IN ('self_serve','team_scheduled')),
  sold_separately boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  is_standard boolean NOT NULL DEFAULT false,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (therapist_id, slug)
);
CREATE UNIQUE INDEX therapist_one_standard ON public.therapist_session_types(therapist_id) WHERE is_standard;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.therapist_session_types TO authenticated;
GRANT ALL ON public.therapist_session_types TO service_role;
ALTER TABLE public.therapist_session_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read active types" ON public.therapist_session_types FOR SELECT TO authenticated
  USING (public.is_org_admin(auth.uid(), org_id) OR (active AND public.is_org_member(auth.uid(), org_id)) OR public.is_therapist(auth.uid(), therapist_id));
CREATE POLICY "admins insert types" ON public.therapist_session_types FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "admins update types" ON public.therapist_session_types FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "admins delete types" ON public.therapist_session_types FOR DELETE TO authenticated USING (public.is_org_admin(auth.uid(), org_id) AND NOT is_standard);

CREATE OR REPLACE FUNCTION public.enforce_session_type_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  select org_id into new.org_id from public.therapists where id = new.therapist_id;
  new.updated_at := now();
  return new;
end $$;
CREATE TRIGGER session_type_org BEFORE INSERT OR UPDATE ON public.therapist_session_types FOR EACH ROW EXECUTE FUNCTION public.enforce_session_type_org();

-- Every therapist gets a Standard type from their current rate.
INSERT INTO public.therapist_session_types (org_id, therapist_id, name, slug, minutes, price_cents, bundle_sizes, bundle_discount_pct, ghl_calendar_id, booking_mode, sold_separately, active, is_standard, sort)
SELECT t.org_id, t.id, 'Standard session', 'standard', t.session_minutes, t.session_price_cents, coalesce(t.bundle_sizes, '{}'), coalesce(t.bundle_discount_pct, 0), t.ghl_calendar_id, 'self_serve', true, true, true, 0
FROM public.therapists t ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.therapist_default_type() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  insert into public.therapist_session_types (org_id, therapist_id, name, slug, minutes, price_cents, bundle_sizes, bundle_discount_pct, ghl_calendar_id, is_standard)
  values (new.org_id, new.id, 'Standard session', 'standard', new.session_minutes, new.session_price_cents, coalesce(new.bundle_sizes, '{}'), coalesce(new.bundle_discount_pct, 0), new.ghl_calendar_id, true)
  on conflict do nothing;
  return new;
end $$;
CREATE TRIGGER therapist_default_type AFTER INSERT ON public.therapists FOR EACH ROW EXECUTE FUNCTION public.therapist_default_type();

COMMENT ON COLUMN public.therapists.session_price_cents IS 'DEPRECATED: prices live on therapist_session_types';
COMMENT ON COLUMN public.therapists.bundle_sizes IS 'DEPRECATED: bundles live on therapist_session_types';
COMMENT ON COLUMN public.therapists.bundle_discount_pct IS 'DEPRECATED: bundles live on therapist_session_types';

ALTER TABLE public.session_credit_lots ADD COLUMN session_type_id uuid REFERENCES public.therapist_session_types(id);
UPDATE public.session_credit_lots l SET session_type_id = st.id FROM public.therapist_session_types st WHERE l.therapist_id IS NOT NULL AND st.therapist_id = l.therapist_id AND st.is_standard AND l.session_type_id IS NULL;

CREATE TABLE public.session_schedule_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  lot_id uuid NOT NULL REFERENCES public.session_credit_lots(id) ON DELETE CASCADE,
  therapist_id uuid NOT NULL REFERENCES public.therapists(id),
  session_type_id uuid NOT NULL REFERENCES public.therapist_session_types(id),
  reason text NOT NULL DEFAULT 'team_scheduled' CHECK (reason IN ('team_scheduled','awaiting_calendar')),
  sessions_owed integer NOT NULL CHECK (sessions_owed >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lot_id)
);
GRANT SELECT, UPDATE ON public.session_schedule_tasks TO authenticated;
GRANT ALL ON public.session_schedule_tasks TO service_role;
ALTER TABLE public.session_schedule_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read tasks" ON public.session_schedule_tasks FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "admins update tasks" ON public.session_schedule_tasks FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

ALTER TABLE public.sessions ADD COLUMN therapist_session_type_id uuid REFERENCES public.therapist_session_types(id), ADD COLUMN schedule_task_id uuid REFERENCES public.session_schedule_tasks(id);

CREATE TABLE public.product_session_inclusions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  session_type_id uuid NOT NULL REFERENCES public.therapist_session_types(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  UNIQUE (product_id, session_type_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_session_inclusions TO authenticated;
GRANT ALL ON public.product_session_inclusions TO service_role;
ALTER TABLE public.product_session_inclusions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read inclusions" ON public.product_session_inclusions FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "admins write inclusions" ON public.product_session_inclusions FOR ALL TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));

DROP FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean, uuid);
CREATE FUNCTION public.grant_session_lot(_org uuid, _user uuid, _qty integer, _unit_cents integer, _source text, _product uuid, _dedupe text, _is_test boolean DEFAULT false, _therapist uuid DEFAULT NULL, _session_type uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid; st public.therapist_session_types;
begin
  if _qty < 1 then raise exception 'INVALID_QTY'; end if;
  if _session_type is not null then
    select * into st from public.therapist_session_types where id = _session_type and org_id = _org;
    if not found then raise exception 'UNKNOWN_SESSION_TYPE'; end if;
    _therapist := st.therapist_id;
  elsif _therapist is not null then
    select id into _session_type from public.therapist_session_types where therapist_id = _therapist and is_standard;
  end if;
  insert into public.session_credit_lots(org_id, user_id, quantity, unit_price_cents, source, product_id, dedupe_key, is_test, therapist_id, session_type_id)
  values (_org, _user, _qty, _unit_cents, _source, _product, _dedupe, _is_test, _therapist, _session_type)
  on conflict (dedupe_key) do nothing returning id into _id;
  if _id is null then return null; end if;
  insert into public.session_credit_ledger(org_id, user_id, delta, reason, product_id, lot_id, dedupe_key, is_test)
  values (_org, _user, _qty, 'lot_purchased', _product, _id, 'lot:' || _id, _is_test);
  if st.id is not null and (st.booking_mode = 'team_scheduled' or (st.ghl_calendar_id is null and not st.is_standard)) then
    insert into public.session_schedule_tasks(org_id, user_id, lot_id, therapist_id, session_type_id, reason, sessions_owed, is_test)
    values (_org, _user, _id, st.therapist_id, st.id, case when st.booking_mode = 'team_scheduled' then 'team_scheduled' else 'awaiting_calendar' end, _qty, _is_test);
  end if;
  return _id;
end $$;
REVOKE ALL ON FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean, uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean, uuid, uuid) TO service_role;

DROP FUNCTION public.book_session_tx(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, boolean);
CREATE FUNCTION public.book_session_tx(_org uuid, _user uuid, _therapist uuid, _type uuid, _starts timestamptz, _ends timestamptz, _provider text, _consume boolean, _is_test boolean DEFAULT false, _ttype uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid; _lot uuid; _price int; _std boolean;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  if _ttype is null then select id into _ttype from public.therapist_session_types where therapist_id = _therapist and is_standard; end if;
  select is_standard into _std from public.therapist_session_types where id = _ttype and therapist_id = _therapist;
  if _ttype is not null and _std is null then raise exception 'UNKNOWN_SESSION_TYPE'; end if;
  if _consume then
    -- A lot books only its exact type; untyped (legacy) lots book any therapist's Standard type only.
    select l.id, l.unit_price_cents into _lot, _price from public.session_credit_lots l
      where l.org_id = _org and l.user_id = _user and public.lot_remaining(l.id) > 0
        and (l.session_type_id = _ttype or (l.session_type_id is null and coalesce(_std, true) and (l.therapist_id is null or l.therapist_id = _therapist)))
      order by (l.session_type_id is null), (l.therapist_id is null), l.created_at, l.id limit 1;
    if _lot is null then raise exception 'NO_CREDITS'; end if;
  end if;
  insert into public.sessions(org_id, member_user_id, therapist_id, session_type_id, therapist_session_type_id, starts_at, ends_at, status, source, provider, is_test, session_price_cents)
  values (_org, _user, _therapist, _type, _ttype, _starts, _ends, 'booked', 'portal', _provider, _is_test, _price) returning id into _id;
  if _consume then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
    values (_org, _user, -1, 'session_booked', _id, _lot, 'book:' || _id, _is_test);
  end if;
  return _id;
end $$;
REVOKE ALL ON FUNCTION public.book_session_tx(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, boolean, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_session_tx(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, boolean, boolean, uuid) TO service_role;

-- Admin books one owed session of a task as one or more appointments; the paid price is split evenly across them.
CREATE FUNCTION public.schedule_task_book(_task uuid, _starts timestamptz[], _ends timestamptz[], _provider text DEFAULT 'simulated')
 RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare k public.session_schedule_tasks; l public.session_credit_lots; _n int; _ids uuid[] := '{}'; _id uuid; _share int; _first int; _std_type uuid; i int; _unit int;
begin
  select * into k from public.session_schedule_tasks where id = _task for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if k.status <> 'open' or k.sessions_owed < 1 then raise exception 'NOTHING_OWED'; end if;
  _n := coalesce(array_length(_starts, 1), 0);
  if _n < 1 or _n > 10 or _n <> coalesce(array_length(_ends, 1), 0) then raise exception 'INVALID_APPOINTMENTS'; end if;
  select * into l from public.session_credit_lots where id = k.lot_id;
  if public.lot_remaining(l.id) < 1 then raise exception 'NO_CREDITS'; end if;
  perform pg_advisory_xact_lock(hashtext('credits:' || k.user_id::text));
  _unit := coalesce(l.unit_price_cents, 0);
  _share := _unit / _n; _first := _unit - _share * (_n - 1);
  select id into _std_type from public.session_types where org_id = k.org_id and active order by created_at limit 1;
  for i in 1.._n loop
    if _ends[i] <= _starts[i] then raise exception 'INVALID_APPOINTMENTS'; end if;
    insert into public.sessions(org_id, member_user_id, therapist_id, session_type_id, therapist_session_type_id, schedule_task_id, starts_at, ends_at, status, source, provider, is_test, session_price_cents)
    values (k.org_id, k.user_id, k.therapist_id, _std_type, k.session_type_id, k.id, _starts[i], _ends[i], 'booked', 'portal', _provider, k.is_test, case when i = 1 then _first else _share end)
    returning id into _id;
    _ids := _ids || _id;
  end loop;
  insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
  values (k.org_id, k.user_id, -1, 'session_booked', _ids[1], l.id, 'task:' || k.id || ':' || k.sessions_owed, k.is_test);
  update public.session_schedule_tasks set sessions_owed = sessions_owed - 1, status = case when sessions_owed - 1 = 0 then 'done' else 'open' end, updated_at = now() where id = k.id;
  return _ids;
end $$;
REVOKE ALL ON FUNCTION public.schedule_task_book(uuid, timestamptz[], timestamptz[], text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_task_book(uuid, timestamptz[], timestamptz[], text) TO service_role;

DROP FUNCTION public.my_credits_by_therapist(uuid);
CREATE FUNCTION public.my_credits_by_therapist(_org uuid)
 RETURNS TABLE(therapist_id uuid, display_name text, session_type_id uuid, type_name text, minutes integer, booking_mode text, is_standard boolean, has_calendar boolean, remaining integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select l.therapist_id, t.display_name, l.session_type_id, st.name, st.minutes, st.booking_mode, st.is_standard, st.ghl_calendar_id is not null or coalesce(t.ghl_calendar_id, '') <> '' or coalesce(t.is_mock, false), sum(public.lot_remaining(l.id))::int
  from public.session_credit_lots l
  left join public.therapists t on t.id = l.therapist_id
  left join public.therapist_session_types st on st.id = l.session_type_id
  where l.org_id = _org and l.user_id = auth.uid()
  group by l.therapist_id, t.display_name, t.ghl_calendar_id, t.is_mock, l.session_type_id, st.name, st.minutes, st.booking_mode, st.is_standard, st.ghl_calendar_id
  having sum(public.lot_remaining(l.id)) > 0
$$;
GRANT EXECUTE ON FUNCTION public.my_credits_by_therapist(uuid) TO authenticated;