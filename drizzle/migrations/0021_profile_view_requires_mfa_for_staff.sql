create or replace function public.can_view_profile(_viewer uuid, _profile uuid) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select _viewer = _profile or public.is_super_admin(_viewer) or (public.mfa_ok() and exists (
    select 1 from public.org_members a join public.org_members m on m.org_id = a.org_id
    where a.user_id = _viewer and a.role = 'client_admin' and m.user_id = _profile))
$function$;