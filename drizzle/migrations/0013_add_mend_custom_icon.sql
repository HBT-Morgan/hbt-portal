ALTER TABLE public.mend_settings
ADD COLUMN IF NOT EXISTS icon_url text;

COMMENT ON COLUMN public.mend_settings.icon_url IS 'Optional public SVG or PNG replacement for the built-in Mend Chat mark.';