CREATE OR REPLACE FUNCTION public.workshop_registration_open(_starts date, _opens date, _closes date, _timezone text, _at timestamptz DEFAULT now()) RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
 SELECT _starts > local_day AND (_opens IS NULL OR _opens <= local_day) AND coalesce(_closes, _starts - 2) >= local_day
 FROM (SELECT (_at AT TIME ZONE coalesce(nullif(_timezone,''),'America/Chicago'))::date local_day) t
$$;
REVOKE ALL ON FUNCTION public.workshop_registration_open(date,date,date,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workshop_registration_open(date,date,date,text,timestamptz) TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.workshop_date_bookable(_date uuid, _attendance text, _user uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS (
 SELECT 1 FROM public.event_dates d JOIN public.program_events e ON e.id=d.event_id
 WHERE d.id=_date AND e.published AND d.status='open' AND NOT d.sold_out
 AND public.workshop_registration_open(d.starts_on,d.registration_opens_on,d.registration_closes_on,d.timezone)
 AND CASE _attendance WHEN 'in_person' THEN d.in_person_available AND e.formats IN ('in_person','both') WHEN 'virtual' THEN d.virtual_available AND e.formats IN ('virtual','both') ELSE false END
 AND coalesce(public.workshop_seats_left(_date,_attendance,_user),1)>0)
$$;
REVOKE ALL ON FUNCTION public.workshop_date_bookable(uuid,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workshop_date_bookable(uuid,text,uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.request_workshop_date(_event uuid, _date uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE attendance text;
BEGIN
 SELECT CASE WHEN e.formats='virtual' THEN 'virtual' WHEN d.in_person_available THEN 'in_person' ELSE 'virtual' END INTO attendance FROM public.program_events e JOIN public.event_dates d ON d.event_id=e.id WHERE e.id=_event AND d.id=_date;
 RETURN public.request_workshop_date(_event,_date,attendance);
END $$;
CREATE OR REPLACE FUNCTION public.public_workshop_dates(_slug text, _origin text) RETURNS jsonb LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path = public AS $$
DECLARE org uuid; ev public.program_events%ROWTYPE; allowed text[]; result jsonb; wait_url text;
BEGIN
 IF length(_slug)>80 OR _slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(_origin)>300 THEN RETURN jsonb_build_object('error','invalid_request'); END IF;
 SELECT id INTO org FROM public.organizations WHERE slug='healing-broken-trust';
 SELECT allowed_origins INTO allowed FROM public.free_tools_settings WHERE org_id=org;
 IF NOT (_origin=ANY(coalesce(allowed,ARRAY['https://healingbrokentrust.com','https://www.healingbrokentrust.com','https://help.healingbrokentrust.com','https://heal.healingbrokentrust.com']))) THEN RETURN jsonb_build_object('error','origin_not_allowed'); END IF;
 SELECT * INTO ev FROM public.program_events WHERE org_id=org AND slug=_slug AND published AND kind IN ('workshop','intensive');
 IF ev.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT discovery_url INTO wait_url FROM public.support_contact WHERE org_id=org;
 SELECT coalesce(jsonb_agg(jsonb_build_object('starts_on',d.starts_on,'ends_on',d.ends_on,'days',d.days,'start_time',d.start_time,'end_time',d.end_time,'timezone',coalesce(nullif(d.timezone,''),'America/Chicago'),'in_person_available',ev.formats<>'virtual' AND d.in_person_available,'virtual_available',ev.formats<>'in_person' AND d.virtual_available,'sold_out',d.sold_out OR d.status='full','registration_open',d.status='open' AND NOT d.sold_out AND public.workshop_registration_open(d.starts_on,d.registration_opens_on,d.registration_closes_on,d.timezone),'in_person_seats_left',CASE WHEN ev.formats<>'virtual' AND d.in_person_available THEN public.workshop_seats_left(d.id,'in_person') ELSE 0 END,'virtual_seats_left',CASE WHEN ev.formats<>'in_person' AND d.virtual_available THEN public.workshop_seats_left(d.id,'virtual') ELSE 0 END) ORDER BY d.starts_on),'[]'::jsonb) INTO result
 FROM (SELECT * FROM public.event_dates WHERE event_id=ev.id AND org_id=org AND status NOT IN ('cancelled','past') AND starts_on>(now() AT TIME ZONE coalesce(nullif(timezone,''),'America/Chicago'))::date ORDER BY starts_on LIMIT 500) d;
 RETURN jsonb_build_object('name',ev.title,'slug',ev.slug,'dates',result,'waitlist_url',coalesce(wait_url,'https://healingbrokentrust.com/speak-with-someone-now'));
END $$;
REVOKE ALL ON FUNCTION public.public_workshop_dates(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_workshop_dates(text,text) TO anon,authenticated,service_role;