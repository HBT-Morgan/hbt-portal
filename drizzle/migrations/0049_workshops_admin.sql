ALTER TABLE public.program_events
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS audience text,
  ADD COLUMN IF NOT EXISTS formats text NOT NULL DEFAULT 'both',
  ADD COLUMN IF NOT EXISTS description_html text,
  ADD COLUMN IF NOT EXISTS venue_name text,
  ADD COLUMN IF NOT EXISTS venue_address text,
  ADD COLUMN IF NOT EXISTS venue_map_url text,
  ADD COLUMN IF NOT EXISTS venue_hotel_url text,
  ADD COLUMN IF NOT EXISTS default_days integer NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS default_start_time time NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS default_end_time time NOT NULL DEFAULT '18:00',
  ADD COLUMN IF NOT EXISTS default_timezone text NOT NULL DEFAULT 'America/Chicago',
  ADD COLUMN IF NOT EXISTS capacity_in_person integer,
  ADD COLUMN IF NOT EXISTS capacity_virtual integer,
  ADD COLUMN IF NOT EXISTS program_only boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cover_image_url text;

UPDATE public.program_events e SET slug = 'live-couples-workshop', audience = 'couples', formats = 'both',
  capacity_in_person = e.capacity_per_weekend, default_days = 2,
  venue_name = v.name, venue_address = v.address, venue_map_url = v.map_url, venue_hotel_url = v.booking_url
FROM (SELECT o.id AS org_id FROM public.organizations o) x
LEFT JOIN public.workshop_venue v ON v.org_id = x.org_id
WHERE e.org_id = x.org_id AND e.title = 'Live Couples Workshop' AND e.slug IS NULL;
UPDATE public.program_events SET slug = 'betrayed-3-hour-workshop', audience = 'betrayed', formats = 'virtual', default_days = 1 WHERE title = 'Betrayed 3 Hour Workshop' AND slug IS NULL;
UPDATE public.program_events SET slug = 'unfaithful-3-hour-workshop', audience = 'unfaithful', formats = 'virtual', default_days = 1 WHERE title = 'Unfaithful 3 Hour Workshop' AND slug IS NULL;

ALTER TABLE public.program_events
  ADD CONSTRAINT program_events_formats_check CHECK (formats IN ('in_person','virtual','both')),
  ADD CONSTRAINT program_events_audience_check CHECK (audience IS NULL OR audience IN ('couples','betrayed','unfaithful','all')),
  ADD CONSTRAINT program_events_default_days_check CHECK (default_days BETWEEN 1 AND 7),
  ADD CONSTRAINT program_events_caps_check CHECK ((capacity_in_person IS NULL OR capacity_in_person > 0) AND (capacity_virtual IS NULL OR capacity_virtual > 0)),
  ADD CONSTRAINT program_events_slug_format CHECK (slug IS NULL OR slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
CREATE UNIQUE INDEX IF NOT EXISTS program_events_org_slug_key ON public.program_events(org_id, slug) WHERE slug IS NOT NULL;
COMMENT ON COLUMN public.program_events.capacity_per_weekend IS 'DEPRECATED: replaced by capacity_in_person / capacity_virtual';
COMMENT ON TABLE public.workshop_venue IS 'DEPRECATED: venue now lives on each workshop (program_events.venue_*); amenities/gallery still read from here';

ALTER TABLE public.event_dates
  ADD COLUMN IF NOT EXISTS capacity_in_person integer,
  ADD COLUMN IF NOT EXISTS capacity_virtual integer,
  ADD COLUMN IF NOT EXISTS in_person_available boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS virtual_available boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS registration_opens_on date,
  ADD COLUMN IF NOT EXISTS registration_closes_on date,
  ADD COLUMN IF NOT EXISTS sold_out boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE public.event_dates DROP CONSTRAINT event_dates_status_check;
ALTER TABLE public.event_dates ADD CONSTRAINT event_dates_status_check CHECK (status IN ('open','full','past','cancelled'));
ALTER TABLE public.event_dates ADD CONSTRAINT event_dates_caps_check CHECK ((capacity_in_person IS NULL OR capacity_in_person > 0) AND (capacity_virtual IS NULL OR capacity_virtual > 0));

ALTER TABLE public.event_registrations
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS needs_follow_up boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS follow_up_note text,
  ADD COLUMN IF NOT EXISTS attended text;
UPDATE public.event_registrations SET source = 'stripe' WHERE purchase_id IS NOT NULL;
ALTER TABLE public.event_registrations
  ADD CONSTRAINT event_registrations_source_check CHECK (source IN ('member','stripe','admin')),
  ADD CONSTRAINT event_registrations_attended_check CHECK (attended IS NULL OR attended IN ('attended','no_show'));

-- Dates with registrations are cancelled, never deleted.
CREATE OR REPLACE FUNCTION public.event_dates_no_delete_with_registrations()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.event_registrations r WHERE r.event_date_id = OLD.id) THEN
    RAISE EXCEPTION 'This date has registrations. Cancel it instead.';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS event_dates_no_delete ON public.event_dates;
CREATE TRIGGER event_dates_no_delete BEFORE DELETE ON public.event_dates FOR EACH ROW EXECUTE FUNCTION public.event_dates_no_delete_with_registrations();

-- Seats left for one date and format (NULL = no limit).
CREATE OR REPLACE FUNCTION public.workshop_seats_left(_date uuid, _attendance text, _except_user uuid DEFAULT NULL)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN cap IS NULL THEN NULL ELSE greatest(cap - (
    SELECT count(*) FROM public.event_registrations r WHERE r.event_date_id = _date AND r.attendance = _attendance AND r.status = 'confirmed' AND r.user_id IS DISTINCT FROM _except_user
  )::int, 0) END
  FROM (SELECT CASE WHEN _attendance = 'in_person' THEN coalesce(d.capacity_in_person, e.capacity_in_person) ELSE coalesce(d.capacity_virtual, e.capacity_virtual) END AS cap
        FROM public.event_dates d JOIN public.program_events e ON e.id = d.event_id WHERE d.id = _date) c
$$;
REVOKE ALL ON FUNCTION public.workshop_seats_left(uuid, text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.workshop_seats_left(uuid, text, uuid) TO authenticated, service_role;

-- Can a member pick this date/format right now?
CREATE OR REPLACE FUNCTION public.workshop_date_bookable(_date uuid, _attendance text, _user uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.event_dates d JOIN public.program_events e ON e.id = d.event_id
    WHERE d.id = _date AND e.published AND d.status = 'open' AND NOT d.sold_out AND d.ends_on >= current_date
      AND (d.registration_opens_on IS NULL OR d.registration_opens_on <= current_date)
      AND (d.registration_closes_on IS NULL OR d.registration_closes_on >= current_date)
      AND CASE _attendance
        WHEN 'in_person' THEN d.in_person_available AND e.formats IN ('in_person','both')
        WHEN 'virtual' THEN d.virtual_available AND e.formats IN ('virtual','both')
        ELSE false END
      AND coalesce(public.workshop_seats_left(_date, _attendance, _user), 1) > 0
  )
$$;
REVOKE ALL ON FUNCTION public.workshop_date_bookable(uuid, text, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.workshop_date_bookable(uuid, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.request_workshop_date(_event uuid, _date uuid, _attendance text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _org uuid; _registration uuid;
BEGIN
  IF _attendance IS NULL OR _attendance NOT IN ('in_person','virtual') THEN RAISE EXCEPTION 'Choose in person or virtual'; END IF;
  SELECT e.org_id INTO _org FROM public.program_events e JOIN public.event_dates d ON d.event_id=e.id AND d.id=_date WHERE e.id=_event;
  IF _org IS NULL OR NOT public.has_event_access(auth.uid(), _event) OR NOT public.workshop_date_bookable(_date, _attendance, auth.uid()) THEN RAISE EXCEPTION 'Workshop date is unavailable'; END IF;
  INSERT INTO public.event_registrations(org_id,event_id,user_id,event_date_id,status,requested_at,confirmed_at,attendance)
  VALUES(_org,_event,auth.uid(),_date,'requested',now(),null,_attendance)
  ON CONFLICT(event_id,user_id) DO UPDATE SET event_date_id=excluded.event_date_id,attendance=excluded.attendance,status='requested',requested_at=now(),confirmed_at=null,needs_follow_up=false,follow_up_note=null,updated_at=now()
  RETURNING id INTO _registration;
  PERFORM public.enqueue_ghl_event(_org,auth.uid(),'workshop_date_requested',jsonb_build_object('event_id',_event,'event_date_id',_date,'attendance',_attendance), 'workshop-date:'||auth.uid()::text||':'||_event::text||':'||_date::text||':'||_attendance);
  RETURN _registration;
END $function$;
