CREATE POLICY knowledge_files_admin ON storage.objects FOR ALL TO authenticated USING (bucket_id='knowledge-files' AND public.is_org_admin(auth.uid(), (split_part(name,'/',1))::uuid)) WITH CHECK (bucket_id='knowledge-files' AND public.is_org_admin(auth.uid(), (split_part(name,'/',1))::uuid));
CREATE FUNCTION public.wake_session_waitlist() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE tid uuid; uid uuid; BEGIN
 IF TG_TABLE_NAME='sessions' THEN
 IF TG_OP<>'UPDATE' OR NOT ((NEW.status='cancelled' AND OLD.status IN ('booked','confirmed')) OR NEW.starts_at IS DISTINCT FROM OLD.starts_at) THEN RETURN NEW; END IF;
 tid:=OLD.therapist_id; uid:=OLD.member_user_id;
 ELSIF TG_TABLE_NAME='therapists' THEN
 IF NEW.weekly_hours IS NOT DISTINCT FROM OLD.weekly_hours THEN RETURN NEW; END IF; tid:=NEW.id;uid:=NEW.user_id;
 ELSE tid:=coalesce(NEW.therapist_id,OLD.therapist_id); SELECT user_id INTO uid FROM public.therapists WHERE id=tid; END IF;
 IF tid IS NULL OR EXISTS(SELECT 1 FROM public.profiles WHERE id=uid AND email LIKE 'qa-%@hbt.example') OR NOT EXISTS(SELECT 1 FROM public.session_waitlist w JOIN public.profiles p ON p.id=w.member_id WHERE w.therapist_id=tid AND w.status='waiting' AND p.email NOT LIKE 'qa-%@hbt.example') THEN RETURN NEW; END IF;
 PERFORM net.http_post(url:='https://project--b900c4bc-8481-4c54-a0cb-1c777de91696.lovable.app/api/public/cron/waitlist',headers:=jsonb_build_object('Content-Type','application/json','x-cron-token',(SELECT token FROM private.cron_tokens WHERE name='ghl_outbox')),body:=jsonb_build_object('therapistId',tid),timeout_milliseconds:=30000);
 RETURN NEW;
 EXCEPTION WHEN OTHERS THEN RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.wake_session_waitlist() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER waitlist_slot_cancelled AFTER UPDATE OF status,starts_at ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.wake_session_waitlist();
CREATE TRIGGER waitlist_availability_added AFTER UPDATE OF weekly_hours ON public.therapists FOR EACH ROW EXECUTE FUNCTION public.wake_session_waitlist();
CREATE TRIGGER waitlist_override_added AFTER INSERT OR UPDATE OR DELETE ON public.therapist_overrides FOR EACH ROW EXECUTE FUNCTION public.wake_session_waitlist();
CREATE FUNCTION public.validate_preferred_therapist() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN IF NEW.preferred_therapist_id IS DISTINCT FROM OLD.preferred_therapist_id AND NEW.preferred_therapist_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.therapists t JOIN public.org_members m ON m.org_id=t.org_id WHERE t.id=NEW.preferred_therapist_id AND t.active AND m.user_id=NEW.id) THEN RAISE EXCEPTION 'Therapist unavailable'; END IF; RETURN NEW; END $$;
CREATE TRIGGER validate_profile_therapist BEFORE UPDATE OF preferred_therapist_id ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.validate_preferred_therapist();