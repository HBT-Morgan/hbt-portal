ALTER TABLE public.lessons ADD COLUMN IF NOT EXISTS audio_path text, ADD COLUMN IF NOT EXISTS thumbnail_path text;
ALTER TABLE public.lesson_progress ADD COLUMN IF NOT EXISTS video_position_seconds numeric, ADD COLUMN IF NOT EXISTS audio_position_seconds numeric;
COMMENT ON COLUMN public.lessons.audio_path IS 'lesson-files path of the lesson audio clip';
COMMENT ON COLUMN public.lessons.thumbnail_path IS 'lesson-files path of the 800x450 lesson thumbnail';