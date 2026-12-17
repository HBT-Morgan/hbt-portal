drop policy "admins insert members" on public.org_members;
create policy "super inserts members" on public.org_members for insert to authenticated
  with check (public.is_super_admin(auth.uid()));
