DROP TRIGGER IF EXISTS audit_session_pricing ON public.session_pricing;
CREATE OR REPLACE FUNCTION public.audit_checkout_flag() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if TG_OP = 'UPDATE' and NEW.stripe_checkout_enabled is not distinct from OLD.stripe_checkout_enabled then return NEW; end if;
  if TG_OP = 'INSERT' and NEW.stripe_checkout_enabled = false then return NEW; end if;
  insert into public.audit_log(org_id, actor_id, actor_role, action, record_type, record_id, meta)
  values (NEW.org_id, auth.uid(), public.audit_role(auth.uid()), case when NEW.stripe_checkout_enabled then 'stripe_checkout.enable' else 'stripe_checkout.disable' end, 'session_pricing', NEW.org_id::text, '{}'::jsonb);
  return NEW;
end $$;
REVOKE EXECUTE ON FUNCTION public.audit_checkout_flag() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER audit_checkout_flag AFTER INSERT OR UPDATE ON public.session_pricing FOR EACH ROW EXECUTE FUNCTION public.audit_checkout_flag();