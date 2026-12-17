ALTER TABLE public.therapists
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS photo_url text,
  ADD COLUMN IF NOT EXISTS session_price_cents integer CHECK (session_price_cents IS NULL OR session_price_cents > 0),
  ADD COLUMN IF NOT EXISTS bundle_sizes integer[] NOT NULL DEFAULT '{5,10,15,30}',
  ADD COLUMN IF NOT EXISTS bundle_discount_pct numeric(5,2) NOT NULL DEFAULT 5 CHECK (bundle_discount_pct >= 0 AND bundle_discount_pct < 90);

ALTER TABLE public.session_credit_lots ADD COLUMN IF NOT EXISTS therapist_id uuid REFERENCES public.therapists(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS session_credit_lots_therapist_idx ON public.session_credit_lots(user_id, therapist_id);
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS session_credits_therapist_id uuid REFERENCES public.therapists(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.session_pricing.list_price_cents IS 'Legacy: only used to price GHL-workflow and manual credits with no therapist; member pricing lives on therapists.';

DROP FUNCTION IF EXISTS public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean);
CREATE FUNCTION public.grant_session_lot(_org uuid, _user uuid, _qty integer, _unit_cents integer, _source text, _product uuid, _dedupe text, _is_test boolean DEFAULT false, _therapist uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare _id uuid;
begin
  if _qty < 1 then raise exception 'INVALID_QTY'; end if;
  insert into public.session_credit_lots(org_id, user_id, quantity, unit_price_cents, source, product_id, dedupe_key, is_test, therapist_id)
  values (_org, _user, _qty, _unit_cents, _source, _product, _dedupe, _is_test, _therapist)
  on conflict (dedupe_key) do nothing returning id into _id;
  if _id is null then return null; end if;
  insert into public.session_credit_ledger(org_id, user_id, delta, reason, product_id, lot_id, dedupe_key, is_test)
  values (_org, _user, _qty, 'lot_purchased', _product, _id, 'lot:' || _id, _is_test);
  return _id;
end $function$;
REVOKE ALL ON FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean, uuid) TO service_role;

-- Therapist-locked credits are used first for that therapist, then any-therapist (legacy) credits; oldest first within each.
CREATE OR REPLACE FUNCTION public.book_session_tx(_org uuid, _user uuid, _therapist uuid, _type uuid, _starts timestamp with time zone, _ends timestamp with time zone, _provider text, _consume boolean, _is_test boolean DEFAULT false)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare _id uuid; _lot uuid; _price int;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  if _consume then
    select l.id, l.unit_price_cents into _lot, _price from public.session_credit_lots l
      where l.org_id = _org and l.user_id = _user and (l.therapist_id is null or l.therapist_id = _therapist) and public.lot_remaining(l.id) > 0
      order by (l.therapist_id is null), l.created_at, l.id limit 1;
    if _lot is null then raise exception 'NO_CREDITS'; end if;
  end if;
  insert into public.sessions(org_id, member_user_id, therapist_id, session_type_id, starts_at, ends_at, status, source, provider, is_test, session_price_cents)
  values (_org, _user, _therapist, _type, _starts, _ends, 'booked', 'portal', _provider, _is_test, _price) returning id into _id;
  if _consume then
    insert into public.session_credit_ledger(org_id, user_id, delta, reason, session_id, lot_id, dedupe_key, is_test)
    values (_org, _user, -1, 'session_booked', _id, _lot, 'book:' || _id, _is_test);
  end if;
  return _id;
end $function$;

-- Caller's remaining credits per therapist (null therapist = usable with anyone).
CREATE OR REPLACE FUNCTION public.my_credits_by_therapist(_org uuid)
 RETURNS TABLE(therapist_id uuid, display_name text, remaining integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select l.therapist_id, t.display_name, sum(public.lot_remaining(l.id))::int
  from public.session_credit_lots l left join public.therapists t on t.id = l.therapist_id
  where l.org_id = _org and l.user_id = auth.uid()
  group by l.therapist_id, t.display_name
  having sum(public.lot_remaining(l.id)) > 0
$function$;
REVOKE ALL ON FUNCTION public.my_credits_by_therapist(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_credits_by_therapist(uuid) TO authenticated, service_role;