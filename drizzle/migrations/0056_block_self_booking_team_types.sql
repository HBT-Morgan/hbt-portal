CREATE OR REPLACE FUNCTION public.book_session_tx(_org uuid, _user uuid, _therapist uuid, _type uuid, _starts timestamptz, _ends timestamptz, _provider text, _consume boolean, _is_test boolean DEFAULT false, _ttype uuid DEFAULT NULL)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid; _lot uuid; _price int; _std boolean; _mode text;
begin
  perform pg_advisory_xact_lock(hashtext('credits:' || _user::text));
  if _ttype is null then select id into _ttype from public.therapist_session_types where therapist_id = _therapist and is_standard; end if;
  select is_standard, booking_mode into _std, _mode from public.therapist_session_types where id = _ttype and therapist_id = _therapist;
  if _ttype is not null and _std is null then raise exception 'UNKNOWN_SESSION_TYPE'; end if;
  if _mode = 'team_scheduled' then raise exception 'NOT_SELF_SERVE'; end if;
  if _consume then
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