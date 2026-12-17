ALTER TABLE public.mend_sources ADD COLUMN display_title text, ADD COLUMN file_size bigint, ADD COLUMN file_mime text, ADD COLUMN file_bucket text NOT NULL DEFAULT 'mend-sources', ADD COLUMN members_can_open boolean NOT NULL DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN preferred_therapist_id uuid REFERENCES public.therapists(id) ON DELETE SET NULL;
CREATE TABLE public.session_waitlist (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE, member_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, therapist_id uuid NOT NULL REFERENCES public.therapists(id) ON DELETE CASCADE, preferred_days integer[] NOT NULL DEFAULT '{}', preferred_times text[] NOT NULL DEFAULT '{}', note text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','notified','booked','cancelled')), created_at timestamptz NOT NULL DEFAULT now(), notified_at timestamptz, CONSTRAINT waitlist_note_length CHECK (char_length(note)<=200), CONSTRAINT waitlist_days CHECK (preferred_days <@ ARRAY[1,2,3,4,5,6,7]), CONSTRAINT waitlist_times CHECK (preferred_times <@ ARRAY['morning','afternoon','evening']::text[]));
GRANT SELECT ON public.session_waitlist TO authenticated;
GRANT ALL ON public.session_waitlist TO service_role;
ALTER TABLE public.session_waitlist ENABLE ROW LEVEL SECURITY;
CREATE POLICY waitlist_own_read ON public.session_waitlist FOR SELECT TO authenticated USING ((member_id=auth.uid() AND public.is_org_member(auth.uid(),org_id)) OR public.is_org_admin(auth.uid(),org_id));
CREATE UNIQUE INDEX waitlist_one_active ON public.session_waitlist(member_id,therapist_id) WHERE status IN ('waiting','notified');
CREATE FUNCTION public.therapist_waitlist() RETURNS TABLE(id uuid,therapist_id uuid,client_name text,created_at timestamptz,preferred_days integer[],preferred_times text[],status text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT w.id,w.therapist_id,trim(coalesce(p.first_name,'')||' '||coalesce(left(p.last_name,1)||'.','')),w.created_at,w.preferred_days,w.preferred_times,w.status FROM public.session_waitlist w JOIN public.profiles p ON p.id=w.member_id WHERE public.is_therapist(auth.uid(),w.therapist_id) ORDER BY w.created_at $$;
REVOKE ALL ON FUNCTION public.therapist_waitlist() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.therapist_waitlist() TO authenticated,service_role;
CREATE FUNCTION public.waitlist_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO public.audit_log(org_id,actor_id,actor_role,action,record_type,record_id,meta) VALUES(NEW.org_id,coalesce(auth.uid(),NEW.member_id),public.audit_role(auth.uid()),'waitlist.'||CASE WHEN TG_OP='INSERT' THEN 'join' ELSE NEW.status END,'session_waitlist',NEW.id::text,jsonb_build_object('therapist_id',NEW.therapist_id));
 IF TG_OP='INSERT' OR NEW.status IN ('booked','cancelled') THEN
 PERFORM public.enqueue_ghl_event(NEW.org_id,NEW.member_id,CASE WHEN TG_OP='INSERT' THEN 'session_waitlist_joined' ELSE 'session_waitlist_removed' END,jsonb_build_object('therapist', (SELECT display_name FROM public.therapists WHERE id=NEW.therapist_id),'date',to_char(NEW.created_at,'YYYY-MM-DD'),'status',NEW.status), 'waitlist:'||NEW.id||':'||NEW.status);
 END IF; END IF; RETURN NEW; END $$;
CREATE TRIGGER waitlist_audit AFTER INSERT OR UPDATE ON public.session_waitlist FOR EACH ROW EXECUTE FUNCTION public.waitlist_change();
CREATE FUNCTION public.waitlist_session_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.therapist_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.status IN ('booked','confirmed') THEN UPDATE public.session_waitlist SET status='booked' WHERE member_id=NEW.member_user_id AND therapist_id=NEW.therapist_id AND status IN ('waiting','notified'); END IF;
 IF NEW.status='completed' THEN UPDATE public.profiles SET preferred_therapist_id=NEW.therapist_id WHERE id=NEW.member_user_id AND preferred_therapist_id IS NULL; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER waitlist_session_booked AFTER INSERT OR UPDATE OF status ON public.sessions FOR EACH ROW EXECUTE FUNCTION public.waitlist_session_change();
CREATE FUNCTION public.reset_waitlist_notifications() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE n integer; BEGIN UPDATE public.session_waitlist SET status='waiting',notified_at=NULL WHERE status='notified' AND notified_at<now()-interval '7 days'; GET DIAGNOSTICS n=ROW_COUNT; RETURN n; END $$;
REVOKE ALL ON FUNCTION public.reset_waitlist_notifications() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reset_waitlist_notifications() TO service_role;