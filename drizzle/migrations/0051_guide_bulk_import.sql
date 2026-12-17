ALTER TABLE public.mend_sources DROP CONSTRAINT IF EXISTS mend_sources_status_check;
ALTER TABLE public.mend_sources ADD CONSTRAINT mend_sources_status_check CHECK (status IN ('queued','processing','indexed','failed','needs_text'));
ALTER TABLE public.mend_sources ADD COLUMN IF NOT EXISTS file_hash text, ADD COLUMN IF NOT EXISTS original_filename text;
CREATE INDEX IF NOT EXISTS mend_sources_file_hash_idx ON public.mend_sources (org_id, file_hash) WHERE file_hash IS NOT NULL;