ALTER TABLE public.mend_sources
  ADD COLUMN IF NOT EXISTS ocr_pages_total integer,
  ADD COLUMN IF NOT EXISTS ocr_pages_done integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ocr_ai_pages integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ocr_used boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ocr_lease_until timestamptz;
COMMENT ON COLUMN public.mend_sources.ocr_ai_pages IS 'Pages sent to the AI reader (usage log, includes retries).';