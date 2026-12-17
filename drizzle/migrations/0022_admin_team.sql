CREATE TABLE public.admin_team (
  user_id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','active','removed','cancelled')),
  previous_role text NOT NULL DEFAULT 'none' CHECK (previous_role IN ('member','partner','none')),
  had_membership boolean NOT NULL DEFAULT false,
  is_owner boolean NOT NULL DEFAULT false,
  added_by uuid,
  added_at timestamptz NOT NULL DEFAULT now(),
  invite_expires_at timestamptz,
  last_sent_at timestamptz,
  removed_by uuid,
  removed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_team TO service_role;
ALTER TABLE public.admin_team ENABLE ROW LEVEL SECURITY;

INSERT INTO public.admin_team (user_id, org_id, status, is_owner, previous_role, had_membership, added_at)
SELECT pa.user_id, o.id, 'active', p.email = 'josh@joshbarter.com', 'none',
  exists(select 1 from public.org_members m where m.user_id = pa.user_id), pa.created_at
FROM public.platform_admins pa CROSS JOIN public.organizations o
LEFT JOIN public.profiles p ON p.id = pa.user_id
WHERE o.slug = 'healing-broken-trust'
ON CONFLICT DO NOTHING;
INSERT INTO public.admin_team (user_id, org_id, status, previous_role, had_membership, added_at)
SELECT m.user_id, m.org_id, 'active', 'member', true, m.created_at
FROM public.org_members m JOIN public.organizations o ON o.id = m.org_id AND o.slug = 'healing-broken-trust'
WHERE m.role = 'client_admin'
ON CONFLICT DO NOTHING;

-- Raw admin role (no MFA gate); callers are service-role server functions that already verified aal2.
CREATE OR REPLACE FUNCTION public.team_is_admin(_uid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists(select 1 from public.platform_admins where user_id = _uid)
      or exists(select 1 from public.org_members where user_id = _uid and role = 'client_admin')
$$;

CREATE OR REPLACE FUNCTION public.team_active_admin_count(_org uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select count(distinct u)::int from (
    select user_id u from public.platform_admins
    union select user_id from public.org_members where org_id = _org and role = 'client_admin') x
$$;

-- Invite (new account, pending) or promote (existing account, active immediately).
CREATE OR REPLACE FUNCTION public.team_add_admin(_actor uuid, _org uuid, _target uuid, _pending boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare prev text; had boolean;
begin
  if not public.team_is_admin(_actor) then raise exception 'Only admins can add admins'; end if;
  if not public.hit_rate_limit('admin_invite:' || _actor::text, 10, 3600) then raise exception 'Too many invites. Try again later.'; end if;
  if public.team_is_admin(_target) then raise exception 'That person is already an admin'; end if;
  if exists(select 1 from public.admin_team where user_id = _target and status = 'pending' and invite_expires_at > now()) then
    raise exception 'That person already has a pending invite'; end if;
  had := exists(select 1 from public.org_members where user_id = _target and org_id = _org);
  prev := case when exists(select 1 from public.therapists where user_id = _target and active) then 'partner'
               when had then 'member' else 'none' end;
  insert into public.admin_team(user_id, org_id, status, previous_role, had_membership, added_by, added_at, invite_expires_at, last_sent_at, removed_by, removed_at, updated_at)
  values (_target, _org, case when _pending then 'pending' else 'active' end, prev, had, _actor, now(),
          case when _pending then now() + interval '7 days' end, case when _pending then now() end, null, null, now())
  on conflict (user_id) do update set status = excluded.status, previous_role = excluded.previous_role, had_membership = excluded.had_membership,
    added_by = excluded.added_by, added_at = excluded.added_at, invite_expires_at = excluded.invite_expires_at,
    last_sent_at = excluded.last_sent_at, removed_by = null, removed_at = null, updated_at = now();
  if not _pending then
    if had then update public.org_members set role = 'client_admin' where user_id = _target and org_id = _org;
    else insert into public.org_members(org_id, user_id, role) values (_org, _target, 'client_admin'); end if;
  end if;
  return prev;
end $$;

CREATE OR REPLACE FUNCTION public.team_resend_invite(_actor uuid, _target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if not public.team_is_admin(_actor) then raise exception 'Only admins can resend invites'; end if;
  if not public.hit_rate_limit('admin_invite:' || _actor::text, 10, 3600) then raise exception 'Too many invites. Try again later.'; end if;
  update public.admin_team set invite_expires_at = now() + interval '7 days', last_sent_at = now(), updated_at = now()
  where user_id = _target and status = 'pending';
  if not found then raise exception 'No pending invite'; end if;
end $$;

-- Remove admin access or cancel a pending invite. Returns previous_role ('none' => caller deactivates the account).
CREATE OR REPLACE FUNCTION public.team_remove_admin(_actor uuid, _org uuid, _target uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare r public.admin_team;
begin
  if not public.team_is_admin(_actor) then raise exception 'Only admins can remove admins'; end if;
  if _actor = _target then raise exception 'You cannot remove your own admin access'; end if;
  select * into r from public.admin_team where user_id = _target;
  if r.is_owner or exists(select 1 from public.platform_admins where user_id = _target) then raise exception 'The owner cannot be removed'; end if;
  if r.status = 'pending' then
    update public.admin_team set status = 'cancelled', removed_by = _actor, removed_at = now(), updated_at = now() where user_id = _target;
    return r.previous_role;
  end if;
  if not public.team_is_admin(_target) then raise exception 'That person is not an admin'; end if;
  if public.team_active_admin_count(_org) <= 1 then raise exception 'There must always be at least one admin'; end if;
  if coalesce(r.had_membership, false) then update public.org_members set role = 'member' where user_id = _target and org_id = _org;
  else delete from public.org_members where user_id = _target and org_id = _org and role = 'client_admin'; end if;
  insert into public.admin_team(user_id, org_id, status, removed_by, removed_at) values (_target, _org, 'removed', _actor, now())
  on conflict (user_id) do update set status = 'removed', removed_by = _actor, removed_at = now(), updated_at = now();
  delete from auth.sessions where user_id = _target;
  return coalesce(r.previous_role, 'member');
end $$;

-- Caller activates their own pending, unexpired invite at sign-in.
CREATE OR REPLACE FUNCTION public.accept_admin_invite() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare r public.admin_team;
begin
  select * into r from public.admin_team where user_id = auth.uid() and status = 'pending' and invite_expires_at > now();
  if not found then return false; end if;
  update public.admin_team set status = 'active', updated_at = now() where user_id = r.user_id;
  if exists(select 1 from public.org_members where user_id = r.user_id and org_id = r.org_id) then
    update public.org_members set role = 'client_admin' where user_id = r.user_id and org_id = r.org_id;
  else insert into public.org_members(org_id, user_id, role) values (r.org_id, r.user_id, 'client_admin'); end if;
  return true;
end $$;

REVOKE ALL ON FUNCTION public.team_is_admin(uuid), public.team_active_admin_count(uuid), public.team_add_admin(uuid,uuid,uuid,boolean),
  public.team_resend_invite(uuid,uuid), public.team_remove_admin(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_is_admin(uuid), public.team_active_admin_count(uuid), public.team_add_admin(uuid,uuid,uuid,boolean),
  public.team_resend_invite(uuid,uuid), public.team_remove_admin(uuid,uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.accept_admin_invite() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_admin_invite() TO authenticated, service_role;