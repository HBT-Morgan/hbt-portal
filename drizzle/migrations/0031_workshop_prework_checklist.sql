ALTER TABLE public.program_events ADD COLUMN IF NOT EXISTS prework_checklist text[] NOT NULL DEFAULT '{}';
GRANT SELECT (prework_checklist), INSERT (prework_checklist), UPDATE (prework_checklist) ON public.program_events TO authenticated;
GRANT ALL ON public.program_events TO service_role;