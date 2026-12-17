CREATE OR REPLACE FUNCTION public.enforce_mend_child_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_TABLE_NAME='mend_source_bodies' THEN
    IF NOT EXISTS(SELECT 1 FROM public.mend_sources s WHERE s.id=NEW.source_id AND s.org_id=NEW.org_id) THEN RAISE EXCEPTION 'source does not belong to organization'; END IF;
  ELSIF TG_TABLE_NAME='mend_chunks' THEN
    IF NOT EXISTS(SELECT 1 FROM public.mend_sources s WHERE s.id=NEW.source_id AND s.org_id=NEW.org_id) THEN RAISE EXCEPTION 'source does not belong to organization'; END IF;
  ELSIF TG_TABLE_NAME='mend_messages' THEN
    IF NOT EXISTS(SELECT 1 FROM public.mend_threads t WHERE t.id=NEW.thread_id AND t.org_id=NEW.org_id AND t.user_id=NEW.user_id) THEN RAISE EXCEPTION 'message does not belong to thread owner'; END IF;
  ELSIF TG_TABLE_NAME='mend_feedback' THEN
    IF NOT EXISTS(SELECT 1 FROM public.mend_messages m WHERE m.id=NEW.message_id AND m.org_id=NEW.org_id AND m.user_id=NEW.user_id AND m.role='assistant') THEN RAISE EXCEPTION 'feedback does not belong to answer owner'; END IF;
  END IF;
  RETURN NEW;
END $$;
