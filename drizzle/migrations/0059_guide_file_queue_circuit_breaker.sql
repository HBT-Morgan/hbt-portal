ALTER TABLE public.mend_settings ADD COLUMN file_queue_paused boolean NOT NULL DEFAULT false;
ALTER TABLE public.mend_settings ADD COLUMN file_queue_pause_reason text;
COMMENT ON COLUMN public.mend_settings.file_queue_paused IS 'Durable shared pause guard for every file-import AI entry point; an explicit verified admin retry resumes after credit/policy recovery.';