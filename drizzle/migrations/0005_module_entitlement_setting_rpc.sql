CREATE OR REPLACE FUNCTION public.set_module_requires_entitlement(_org uuid, _module text, _value boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not public.is_org_admin(auth.uid(), _org) then raise exception 'forbidden'; end if;
  update public.org_modules set requires_entitlement = _value, updated_at = now() where org_id = _org and module = _module;
end $$;
REVOKE ALL ON FUNCTION public.set_module_requires_entitlement(uuid, text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_module_requires_entitlement(uuid, text, boolean) TO authenticated;