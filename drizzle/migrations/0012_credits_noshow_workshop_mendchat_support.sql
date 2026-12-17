-- ===== 1. Session pricing + credit lots =====
CREATE TABLE public.session_pricing (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  list_price_cents int NOT NULL DEFAULT 49900 CHECK (list_price_cents > 0),
  pack_price_cents int NOT NULL DEFAULT 47000 CHECK (pack_price_cents > 0),
  pack_threshold int NOT NULL DEFAULT 5 CHECK (pack_threshold BETWEEN 2 AND 100),
  checkout_url_single text,
  checkout_url_pack text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.session_pricing TO authenticated;
GRANT ALL ON public.session_pricing TO service_role;
ALTER TABLE public.session_pricing ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pricing read" ON public.session_pricing FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "pricing admin insert" ON public.session_pricing FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "pricing admin update" ON public.session_pricing FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
INSERT INTO public.session_pricing(org_id) SELECT id FROM public.organizations WHERE slug = 'healing-broken-trust' ON CONFLICT DO NOTHING;
UPDATE public.session_types SET price_cents = 49900 WHERE price_cents = 20000;

CREATE TABLE public.session_credit_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  quantity int NOT NULL CHECK (quantity > 0),
  unit_price_cents int NOT NULL CHECK (unit_price_cents >= 0),
  source text NOT NULL DEFAULT 'ghl',
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  dedupe_key text UNIQUE,
  is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_credit_lots_user ON public.session_credit_lots(org_id, user_id, created_at);
GRANT SELECT ON public.session_credit_lots TO authenticated;
GRANT ALL ON public.session_credit_lots TO service_role;
ALTER TABLE public.session_credit_lots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "lots read" ON public.session_credit_lots FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_org_admin(auth.uid(), org_id));

ALTER TABLE public.session_credit_ledger ADD COLUMN lot_id uuid REFERENCES public.session_credit_lots(id) ON DELETE CASCADE;

WITH u AS (
  SELECT org_id, user_id, sum(delta) FILTER (WHERE delta > 0) AS qty, bool_and(is_test) AS t
  FROM public.session_credit_ledger GROUP BY org_id, user_id
), ins AS (
  INSERT INTO public.session_credit_lots(org_id, user_id, quantity, unit_price_cents, source, is_test, dedupe_key)
  SELECT org_id, user_id, qty, 49900, 'migration', t, 'migration:' || user_id::text FROM u WHERE qty > 0
  RETURNING id, org_id, user_id
)
UPDATE public.session_credit_ledger l SET lot_id = ins.id FROM ins WHERE l.org_id = ins.org_id AND l.user_id = ins.user_id;

CREATE OR REPLACE FUNCTION public.lot_remaining(_lot uuid) RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select coalesce(sum(delta),0)::int from public.session_credit_ledger where lot_id = _lot
$$;

CREATE OR REPLACE FUNCTION public.grant_session_lot(_org uuid, _user uuid, _qty int, _unit_cents int, _source text, _product uuid, _dedupe text, _is_test boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid;
begin
  if _qty < 1 then raise exception 'INVALID_QTY'; end if;
  insert into public.session_credit_lots(org_id, user_id, quantity, unit_price_cents, source, product_id, dedupe_key, is_test)
  values (_org, _user, _qty, _unit_cents, _source, _product, _dedupe, _is_test)
  on conflict (dedupe_key) do nothing returning id into _id;
  if _id is null then return null; end if;
  insert into public.session_credit_ledger(org_id, user_id, delta, reason, product_id, lot_id, dedupe_key, is_test)
  values (_org, _user, _qty, 'lot_purchased', _product, _id, 'lot:' || _id, _is_test);
  return _id;
end $$;

CREATE OR REPLACE FUNCTION public.consume_session_credits(_org uuid, _user uuid, _n int, _reason text, _product uuid DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare r record; _left int := _n; _take int;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  for r in select l.id, public.lot_remaining(l.id) rem from public.session_credit_lots l where l.org_id = _org and l.user_id = _user order by l.created_at, l.id loop
    exit when _left <= 0;
    if r.rem > 0 then
      _take := least(r.rem, _left);
      insert into public.session_credit_ledger(org_id, user_id, delta, reason, product_id, lot_id) values (_org, _user, -_take, _reason, _product, r.id);
      _left := _left - _take;
    end if;
  end loop;
  return _n - _left;
end $$;

CREATE OR REPLACE FUNCTION public.admin_adjust_credits(_user uuid, _delta int, _reason text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _org uuid; _price int; _lot uuid;
begin
  select id into _org from public.organizations where slug = 'healing-broken-trust';
  if not public.is_org_admin(auth.uid(), _org) or not public.is_org_member(_user, _org) then raise exception 'Forbidden'; end if;
  if coalesce(trim(_reason),'') = '' then raise exception 'Reason required'; end if;
  if _delta > 0 then
    select list_price_cents into _price from public.session_pricing where org_id = _org;
    _lot := public.grant_session_lot(_org, _user, _delta, coalesce(_price, 49900), 'manual', null, 'manual:' || gen_random_uuid()::text);
    update public.session_credit_ledger set reason = 'manual: ' || trim(_reason) where lot_id = _lot;
    return _delta;
  elsif _delta < 0 then
    return -public.consume_session_credits(_org, _user, -_delta, 'manual: ' || trim(_reason));
  end if;
  return 0;
end $$;

CREATE OR REPLACE FUNCTION public.book_session_tx(_org uuid, _user uuid, _therapist uuid, _type uuid, _starts timestamptz, _ends timestamptz, _provider text, _consume boolean, _is_test boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid; _lot uuid; _price int;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  if _consume then
    select l.id, l.unit_price_cents into _lot, _price from public.session_credit_lots l
      where l.org_id = _org and l.user_id = _user and public.lot_remaining(l.id) > 0 order by l.created_at, l.id limit 1;
    if _lot is null then raise exception 'NO_CREDITS'; end if;
  end if;
  insert into public.sessions(org_id, member_user_id, therapist_id, session_type_id, starts_at, ends_at, status, source, provider, is_test, session_price_cents)
  values (_org, _user, _therapist, _type, _starts, _ends, 'booked', 'portal', _provider, _is_test, _price) returning id into _id;
  if _consume then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
    values (_org, _user, -1, 'session_booked', _id, _lot, 'book:' || _id, _is_test);
  end if;
  return _id;
end $$;

CREATE OR REPLACE FUNCTION public.cancel_session_tx(_session uuid, _refund boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare s public.sessions; _refunded boolean := false; _lot uuid; _booked boolean;
begin
  select * into s from public.sessions where id = _session for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if s.status = 'cancelled' then return false; end if;
  update public.sessions set status = 'cancelled', updated_at = now() where id = _session;
  select lot_id, true into _lot, _booked from public.session_credit_ledger where dedupe_key = 'book:' || _session;
  if _refund and s.member_user_id is not null and coalesce(_booked, false) then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
    values (s.org_id, s.member_user_id, 1, 'session_cancel_refund', _session, _lot, 'refund:' || _session, s.is_test)
    on conflict (dedupe_key) do nothing;
    _refunded := found;
  end if;
  return _refunded;
end $$;
REVOKE ALL ON FUNCTION public.lot_remaining(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.lot_remaining(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.grant_session_lot(uuid,uuid,int,int,text,uuid,text,boolean) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_session_credits(uuid,uuid,int,text,uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_session_lot(uuid,uuid,int,int,text,uuid,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_session_credits(uuid,uuid,int,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_adjust_credits(uuid,int,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_credits(uuid,int,text) TO authenticated;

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
    if old.therapist_amount_cents is not null then
      new.session_price_cents := old.session_price_cents; new.therapist_pct := old.therapist_pct;
      new.therapist_amount_cents := old.therapist_amount_cents; new.hbt_amount_cents := old.hbt_amount_cents;
    elsif old.session_price_cents is not null then
      new.session_price_cents := old.session_price_cents;
    end if;
  end if;
  if new.status in ('completed','no_show') and new.therapist_amount_cents is null then
    _price := new.session_price_cents;
    if _price is null then select list_price_cents into _price from public.session_pricing where org_id = new.org_id; end if;
    if _price is null then select price_cents into _price from public.session_types where id = new.session_type_id; end if;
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

ALTER TABLE public.sessions DISABLE TRIGGER sessions_payroll_guard;
UPDATE public.sessions SET session_price_cents = 49900,
  therapist_amount_cents = CASE WHEN therapist_amount_cents IS NULL THEN NULL ELSE round(49900 * coalesce(therapist_pct,60) / 100.0)::int END,
  hbt_amount_cents = CASE WHEN therapist_amount_cents IS NULL THEN NULL ELSE 49900 - round(49900 * coalesce(therapist_pct,60) / 100.0)::int END
  WHERE is_test AND paid_payment_id IS NULL;
ALTER TABLE public.sessions ENABLE TRIGGER sessions_payroll_guard;

-- ===== 2. No-shows + join links =====
ALTER TABLE public.sessions ADD COLUMN no_show_marked_by uuid, ADD COLUMN no_show_marked_at timestamptz, ADD COLUMN join_url text;

CREATE TABLE public.therapist_links (
  therapist_id uuid PRIMARY KEY REFERENCES public.therapists(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  meeting_url text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.therapist_links TO authenticated;
GRANT ALL ON public.therapist_links TO service_role;
ALTER TABLE public.therapist_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "therapist links read" ON public.therapist_links FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id) OR public.is_therapist(auth.uid(), therapist_id));
CREATE POLICY "therapist links admin write" ON public.therapist_links FOR ALL TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
INSERT INTO public.therapist_links(therapist_id, org_id, meeting_url) SELECT id, org_id, NULL FROM public.therapists ON CONFLICT DO NOTHING;

CREATE TABLE public.session_status_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.session_status_log TO authenticated;
GRANT ALL ON public.session_status_log TO service_role;
ALTER TABLE public.session_status_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "status log admin read" ON public.session_status_log FOR SELECT TO authenticated USING (public.is_org_admin(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.sessions_status_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'no_show' then new.no_show_marked_by := auth.uid(); new.no_show_marked_at := now(); end if;
    insert into public.session_status_log(org_id, session_id, from_status, to_status, actor)
    values (new.org_id, new.id, old.status::text, new.status::text, auth.uid());
  elsif tg_op = 'INSERT' and new.status = 'no_show' then
    new.no_show_marked_at := now();
  end if;
  return new;
end $$;
CREATE TRIGGER sessions_status_audit BEFORE INSERT OR UPDATE ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.sessions_status_audit();

CREATE OR REPLACE FUNCTION public.reverse_no_show(_session uuid, _note text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare s public.sessions; _lot uuid; _booked boolean;
begin
  select * into s from public.sessions where id = _session for update;
  if not found or not public.is_org_admin(auth.uid(), s.org_id) then raise exception 'Forbidden'; end if;
  if s.status <> 'no_show' then raise exception 'Session is not a no-show'; end if;
  if s.paid_payment_id is not null then raise exception 'SESSION_LOCKED: session is in a paid payroll period'; end if;
  update public.sessions set status = 'cancelled', updated_at = now() where id = _session;
  update public.session_status_log set note = coalesce(nullif(trim(_note),''), 'No-show reversed') where id = (select id from public.session_status_log where session_id = _session order by created_at desc limit 1);
  select lot_id, true into _lot, _booked from public.session_credit_ledger where dedupe_key = 'book:' || _session;
  if coalesce(_booked, false) and s.member_user_id is not null then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
    values (s.org_id, s.member_user_id, 1, 'no_show_reversed', _session, _lot, 'refund:' || _session, s.is_test)
    on conflict (dedupe_key) do nothing;
    return found;
  end if;
  return false;
end $$;
REVOKE ALL ON FUNCTION public.reverse_no_show(uuid,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reverse_no_show(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_next_session() RETURNS TABLE(session_id uuid, starts_at timestamptz, ends_at timestamptz, therapist_name text, timezone text, has_link boolean, join_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select s.id, s.starts_at, coalesce(s.ends_at, s.starts_at + interval '60 minutes'), t.display_name, t.timezone,
    coalesce(s.join_url, tl.meeting_url) is not null,
    case when now() >= s.starts_at - interval '10 minutes' and now() <= coalesce(s.ends_at, s.starts_at + interval '60 minutes') then coalesce(s.join_url, tl.meeting_url) end
  from public.sessions s left join public.therapists t on t.id = s.therapist_id left join public.therapist_links tl on tl.therapist_id = s.therapist_id
  where s.member_user_id = auth.uid() and s.status in ('booked','confirmed') and coalesce(s.ends_at, s.starts_at + interval '60 minutes') > now()
  order by s.starts_at limit 1
$$;
REVOKE ALL ON FUNCTION public.my_next_session() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_next_session() TO authenticated;

-- ===== 3. Workshop attendance + venue =====
ALTER TABLE public.event_registrations ADD COLUMN attendance text CHECK (attendance IN ('in_person','virtual'));
CREATE OR REPLACE FUNCTION public.request_workshop_date(_event uuid, _date uuid, _attendance text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _org uuid; _registration uuid;
BEGIN
  IF _attendance IS NULL OR _attendance NOT IN ('in_person','virtual') THEN RAISE EXCEPTION 'Choose in person or virtual'; END IF;
  SELECT e.org_id INTO _org FROM public.program_events e JOIN public.event_dates d ON d.event_id=e.id AND d.id=_date WHERE e.id=_event AND e.published AND d.status='open' AND d.ends_on >= current_date;
  IF _org IS NULL OR NOT public.has_event_access(auth.uid(), _event) THEN RAISE EXCEPTION 'Workshop date is unavailable'; END IF;
  INSERT INTO public.event_registrations(org_id,event_id,user_id,event_date_id,status,requested_at,confirmed_at,attendance)
  VALUES(_org,_event,auth.uid(),_date,'requested',now(),null,_attendance)
  ON CONFLICT(event_id,user_id) DO UPDATE SET event_date_id=excluded.event_date_id,attendance=excluded.attendance,status='requested',requested_at=now(),confirmed_at=null,updated_at=now()
  RETURNING id INTO _registration;
  PERFORM public.enqueue_ghl_event(_org,auth.uid(),'workshop_date_requested',jsonb_build_object('event_id',_event,'event_date_id',_date,'attendance',_attendance), 'workshop-date:'||auth.uid()::text||':'||_event::text||':'||_date::text||':'||_attendance);
  RETURN _registration;
END $$;
REVOKE ALL ON FUNCTION public.request_workshop_date(uuid,uuid,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.request_workshop_date(uuid,uuid,text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.request_workshop_date(uuid,uuid) FROM authenticated;
COMMENT ON FUNCTION public.request_workshop_date(uuid,uuid) IS 'DEPRECATED: replaced by request_workshop_date(uuid,uuid,text)';

CREATE TABLE public.workshop_venue (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  city text NOT NULL,
  address text NOT NULL,
  map_url text,
  booking_url text,
  amenities text[] NOT NULL DEFAULT '{}',
  gallery jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.workshop_venue TO authenticated;
GRANT ALL ON public.workshop_venue TO service_role;
ALTER TABLE public.workshop_venue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "venue read" ON public.workshop_venue FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "venue admin insert" ON public.workshop_venue FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "venue admin update" ON public.workshop_venue FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
INSERT INTO public.workshop_venue(org_id, name, city, address, map_url, booking_url, amenities, gallery, note)
SELECT id, 'Stoney Creek Hotel', 'Broken Arrow, OK', '200 W Albany St, Broken Arrow, OK 74012',
  'https://www.google.com/maps/search/?api=1&query=200+W+Albany+St+Broken+Arrow+OK+74012',
  'https://res.windsurfercrs.com/ibe/index.aspx?propertyID=17255&Rooms=1&Adults=2&requesttype=promo&open=BOOK+NOW',
  ARRAY['Free hot breakfast','Indoor/outdoor pool','Free Wi-Fi','In-house bar'],
  '[{"caption":"Expanded King Executive","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/08/EKBN-01-BKN-1-600x400.jpg"},
    {"caption":"Theme Suite with Whirlpool","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/10/TKWN-01-BKN-1-600x400.jpg"},
    {"caption":"Presidential Suite","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/10/Pres-01-BKN-1-600x400.jpg"},
    {"caption":"Extended Stay King Suite","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/10/eken-01-600x400.jpg"},
    {"caption":"King Bunk Bed Suite","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/10/CKXN-01-BKN-1-600x400.jpg"},
    {"caption":"Free hot breakfast","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/08/Breakfast-01-BKN-1-600x400.jpg"},
    {"caption":"Blind Buffalo Bar","url":"https://www.stoneycreekhotels.com/wp-content/uploads/2025/08/Blind-Buffalo-Pourhouse-01-BKN-1-600x400.jpg"}]'::jsonb,
  'Lodging and meals are not included.'
FROM public.organizations WHERE slug = 'healing-broken-trust' ON CONFLICT DO NOTHING;

-- ===== 5. Support contact =====
CREATE TABLE public.support_contact (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text,
  phone text,
  hours text,
  help_text text,
  discovery_url text,
  discovery_label text NOT NULL DEFAULT 'Book a call with our team',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.support_contact TO authenticated;
GRANT ALL ON public.support_contact TO service_role;
ALTER TABLE public.support_contact ENABLE ROW LEVEL SECURITY;
CREATE POLICY "support read" ON public.support_contact FOR SELECT TO authenticated USING (public.is_org_member(auth.uid(), org_id) OR public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "support admin insert" ON public.support_contact FOR INSERT TO authenticated WITH CHECK (public.is_org_admin(auth.uid(), org_id));
CREATE POLICY "support admin update" ON public.support_contact FOR UPDATE TO authenticated USING (public.is_org_admin(auth.uid(), org_id)) WITH CHECK (public.is_org_admin(auth.uid(), org_id));
INSERT INTO public.support_contact(org_id, discovery_url) SELECT id, 'https://api.leadconnectorhq.com/widget/booking/OX2w5j5K4BzxIV4DVYPr' FROM public.organizations WHERE slug = 'healing-broken-trust' ON CONFLICT DO NOTHING;

-- ===== 4. Mend Chat =====
ALTER TABLE public.mend_settings ALTER COLUMN display_name SET DEFAULT 'Mend Chat';
ALTER TABLE public.mend_settings ALTER COLUMN access_mode SET DEFAULT 'all_members';
ALTER TABLE public.mend_settings
  ADD COLUMN privacy_notice text NOT NULL DEFAULT 'Your conversations are private to you. The HBT team cannot read them — they only see anonymous usage totals.

Your messages are processed by an AI service to generate replies. Please don''t share anything you wouldn''t want stored.

Mend Chat is not therapy and is not for emergencies. If you are in crisis, call or text 988. If you are in immediate danger, call 911.

You can delete any conversation, or all of your history, at any time.',
  ADD COLUMN privacy_version int NOT NULL DEFAULT 1,
  ADD COLUMN programs_dirty boolean NOT NULL DEFAULT true;
UPDATE public.mend_settings SET display_name = 'Mend Chat' WHERE display_name = 'Mend';
UPDATE public.mend_settings SET access_mode = 'all_members';

CREATE OR REPLACE FUNCTION public.mend_privacy_version_bump() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
begin
  if new.privacy_notice is distinct from old.privacy_notice then new.privacy_version := old.privacy_version + 1; else new.privacy_version := old.privacy_version; end if;
  return new;
end $$;
CREATE TRIGGER mend_privacy_version_bump BEFORE UPDATE ON public.mend_settings FOR EACH ROW EXECUTE FUNCTION public.mend_privacy_version_bump();

CREATE TABLE public.mend_consents (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  version int NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, version)
);
GRANT SELECT, INSERT ON public.mend_consents TO authenticated;
GRANT ALL ON public.mend_consents TO service_role;
ALTER TABLE public.mend_consents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "consent own read" ON public.mend_consents FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "consent own insert" ON public.mend_consents FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_org_member(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.mend_has_consent(_uid uuid, _org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.mend_consents c join public.mend_settings s on s.org_id = c.org_id where c.org_id = _org and c.user_id = _uid and c.version = s.privacy_version)
$$;
REVOKE ALL ON FUNCTION public.mend_has_consent(uuid,uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mend_has_consent(uuid,uuid) TO authenticated, service_role;

ALTER TABLE public.mend_sources DROP CONSTRAINT IF EXISTS mend_sources_source_type_check;
ALTER TABLE public.mend_sources ADD CONSTRAINT mend_sources_source_type_check CHECK (source_type IN ('file','pasted_text','podcast','youtube','lesson','programs'));

CREATE OR REPLACE FUNCTION public.mend_mark_programs_dirty() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  update public.mend_settings set programs_dirty = true where not programs_dirty;
  return null;
end $$;
CREATE TRIGGER mend_dirty_products AFTER INSERT OR UPDATE OR DELETE ON public.products FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_events AFTER INSERT OR UPDATE OR DELETE ON public.program_events FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_event_dates AFTER INSERT OR UPDATE OR DELETE ON public.event_dates FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_product_events AFTER INSERT OR DELETE ON public.product_events FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_product_courses AFTER INSERT OR DELETE ON public.product_courses FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_venue AFTER INSERT OR UPDATE ON public.workshop_venue FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_pricing AFTER INSERT OR UPDATE ON public.session_pricing FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_support AFTER INSERT OR UPDATE ON public.support_contact FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();
CREATE TRIGGER mend_dirty_courses AFTER INSERT OR UPDATE OR DELETE ON public.courses FOR EACH STATEMENT EXECUTE FUNCTION public.mend_mark_programs_dirty();

UPDATE public.ghl_event_mappings SET add_tags = array_replace(add_tags, 'portal: mend first used', 'portal: mend chat first used') WHERE event = 'mend_first_used';

-- ===== 5b. Avatars (bucket created via storage API) =====
ALTER TABLE public.profiles ADD COLUMN avatar_path text;
CREATE POLICY "avatars own read" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "avatars own insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text AND lower(storage.extension(name)) IN ('png','jpg','jpeg','webp','gif'));
CREATE POLICY "avatars own update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text) WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "avatars own delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
