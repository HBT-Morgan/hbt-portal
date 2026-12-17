ALTER TABLE public.mend_settings
  ADD COLUMN IF NOT EXISTS guide_failure_at timestamptz,
  ADD COLUMN IF NOT EXISTS guide_failure_reason text,
  ADD COLUMN IF NOT EXISTS guide_failure_surface text,
  ADD COLUMN IF NOT EXISTS guide_ok_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_prompt_skips integer NOT NULL DEFAULT 0;