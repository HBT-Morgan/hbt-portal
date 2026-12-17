ALTER TABLE public.event_dates
  ADD COLUMN IF NOT EXISTS days integer NOT NULL DEFAULT 2 CHECK (days BETWEEN 1 AND 7),
  ADD COLUMN IF NOT EXISTS start_time time NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS end_time time NOT NULL DEFAULT '18:00',
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Chicago';
UPDATE public.event_dates SET days = 3, start_time = '09:00', end_time = '16:00' WHERE starts_on < DATE '2026-12-01';
UPDATE public.event_dates SET days = 2, start_time = '09:00', end_time = '18:00' WHERE starts_on >= DATE '2026-12-01';