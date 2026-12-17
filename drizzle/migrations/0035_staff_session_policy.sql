alter table public.security_settings add column staff_absolute_session_hours integer not null default 168 check (staff_absolute_session_hours in (24,168));
alter table public.security_settings alter column idle_minutes_staff set default 1440;
update public.security_settings set idle_minutes_staff=1440 where org_id in (select id from public.organizations where slug='healing-broken-trust');
drop policy "security settings admin update" on public.security_settings;
create policy "security settings admin update" on public.security_settings for update to authenticated using (public.is_org_admin(auth.uid(),org_id)) with check (public.is_org_admin(auth.uid(),org_id) and idle_minutes_staff in (60,480,1440) and staff_absolute_session_hours in (24,168) and idle_minutes_member between 5 and 30 and mend_retention_days between 1 and 3650 and (show_hipaa_badge=false or npp_url ~ '^https://'));
create or replace function public.mfa_ok() returns boolean language sql stable security definer set search_path=public as $$
select case when coalesce(auth.jwt()->>'role','')='service_role' then true
when coalesce(auth.jwt()->>'role','')<>'authenticated' then false
else coalesce(auth.jwt()->>'aal','')='aal2' and exists (
select 1 from public.security_settings s join public.organizations o on o.id=s.org_id
where o.slug='healing-broken-trust' and exists (
select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a
where a->>'method' in ('password','oauth','otp','sso/saml') and to_timestamp((a->>'timestamp')::double precision) > now()-make_interval(hours=>s.staff_absolute_session_hours)
)) end
$$;
grant execute on function public.mfa_ok() to anon,authenticated,service_role;