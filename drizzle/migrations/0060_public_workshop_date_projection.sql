CREATE OR REPLACE FUNCTION public.public_workshop_dates(_slug text, _origin text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid; ev public.program_events%ROWTYPE; allowed text[]; result jsonb; wait_url text;
BEGIN
  IF length(_slug) > 80 OR _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(_origin) > 300 THEN RETURN jsonb_build_object('error','invalid_request'); END IF;
  SELECT id INTO org FROM public.organizations WHERE slug='healing-broken-trust';
  SELECT allowed_origins INTO allowed FROM public.free_tools_settings WHERE org_id=org;
  IF NOT (_origin = ANY(coalesce(allowed, ARRAY['https://healingbrokentrust.com','https://www.healingbrokentrust.com','https://help.healingbrokentrust.com','https://heal.healingbrokentrust.com']))) THEN RETURN jsonb_build_object('error','origin_not_allowed'); END IF;
  SELECT * INTO ev FROM public.program_events WHERE org_id=org AND slug=_slug AND published AND kind IN ('workshop','intensive');
  IF ev.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  SELECT discovery_url INTO wait_url FROM public.support_contact WHERE org_id=org;
  SELECT coalesce(jsonb_agg(jsonb_build_object('starts_on',d.starts_on,'ends_on',d.ends_on,'days',d.days,'start_time',d.start_time,'end_time',d.end_time,'timezone',d.timezone,'in_person_available',ev.formats <> 'virtual' AND d.in_person_available,'virtual_available',ev.formats <> 'in_person' AND d.virtual_available,'sold_out',d.sold_out OR d.status='full','registration_open',d.status='open' AND NOT d.sold_out AND (d.registration_opens_on IS NULL OR d.registration_opens_on <= CURRENT_DATE) AND (d.registration_closes_on IS NULL OR d.registration_closes_on >= CURRENT_DATE),'in_person_seats_left',CASE WHEN ev.formats <> 'virtual' AND d.in_person_available THEN public.workshop_seats_left(d.id,'in_person') ELSE 0 END,'virtual_seats_left',CASE WHEN ev.formats <> 'in_person' AND d.virtual_available THEN public.workshop_seats_left(d.id,'virtual') ELSE 0 END) ORDER BY d.starts_on),'[]'::jsonb) INTO result FROM (SELECT * FROM public.event_dates WHERE event_id=ev.id AND org_id=org AND status NOT IN ('cancelled','past') AND starts_on >= (now() AT TIME ZONE timezone)::date ORDER BY starts_on LIMIT 500) d;
  RETURN jsonb_build_object('name',ev.title,'slug',ev.slug,'dates',result,'waitlist_url',coalesce(wait_url,'https://healingbrokentrust.com/speak-with-someone-now'));
END $$;
REVOKE ALL ON FUNCTION public.public_workshop_dates(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_workshop_dates(text,text) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.public_workshop_dates(text,text) IS 'Origin-gated public projection only: HBT published upcoming workshop schedules and aggregate seat availability; never price, attendee or join link data.';