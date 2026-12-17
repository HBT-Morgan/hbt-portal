ALTER FUNCTION public.audit_log_immutable() SET search_path = public;

-- No SECURITY DEFINER function is callable signed-out, except the footer's trust settings.
DO $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype as is_trigger
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prosecdef
  loop
    if r.sig::text <> 'public_trust_settings()' then
      execute format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    end if;
    if r.is_trigger then
      execute format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', r.sig);
    end if;
  end loop;
end $$;

-- Server-only maintenance/privileged helpers
REVOKE EXECUTE ON FUNCTION public.mend_retention_cleanup() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_ghl_event(uuid, uuid, text, jsonb, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.grant_session_lot(uuid, uuid, integer, integer, text, uuid, text, boolean) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.consume_session_credits(uuid, uuid, integer, text, uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.hit_rate_limit(text, integer, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.delete_test_data(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.match_mend_chunks(uuid, vector, integer) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.audit_role(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.public_trust_settings() TO anon, authenticated;