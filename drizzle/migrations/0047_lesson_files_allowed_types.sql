DROP POLICY IF EXISTS "lesson files admin write" ON storage.objects;
CREATE POLICY "lesson files admin write" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'lesson-files'
  AND public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid)
  AND lower(storage.extension(name)) = ANY (ARRAY[
    'mp4','mov','m4v','webm','mkv','avi','ogv',
    'mp3','m4a','wav','aac','ogg','oga','flac',
    'jpg','jpeg','png','webp','gif','avif','heic',
    'pdf','docx','xlsx','pptx','zip'
  ])
);