create or replace function public.belongs_to_org(_uid uuid, _org uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.org_members where user_id=_uid and org_id=_org)
      or exists (select 1 from public.therapists where user_id=_uid and org_id=_org)
      or exists (select 1 from public.platform_admins where user_id=_uid)
$$;
revoke execute on function public.belongs_to_org(uuid,uuid) from public, anon;
grant execute on function public.belongs_to_org(uuid,uuid) to authenticated, service_role;
drop policy if exists "orgs signed-in read" on public.organizations;
create policy "orgs read by own org" on public.organizations for select to authenticated
  using (public.belongs_to_org(auth.uid(), id));