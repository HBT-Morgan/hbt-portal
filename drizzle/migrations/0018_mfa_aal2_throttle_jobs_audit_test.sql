-- 1. MFA (aal2) required for staff privileges. Service role / internal calls are unaffected.
create or replace function public.mfa_ok() returns boolean language sql stable set search_path = public as $$
  select coalesce(auth.jwt()->>'role', '') <> 'authenticated' or coalesce(auth.jwt()->>'aal', '') = 'aal2'
$$;
grant execute on function public.mfa_ok() to anon, authenticated, service_role;

create or replace function public.is_super_admin(_uid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.mfa_ok() and exists (select 1 from public.platform_admins where user_id = _uid)
$$;
create or replace function public.is_org_admin(_uid uuid, _org uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.mfa_ok() and (public.is_super_admin(_uid) or exists (
    select 1 from public.org_members where user_id = _uid and org_id = _org and role = 'client_admin'))
$$;
create or replace function public.is_therapist(_uid uuid, _therapist uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.mfa_ok() and exists (select 1 from public.therapists where id = _therapist and user_id = _uid and active)
$$;
create or replace function public.is_partner(_uid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.mfa_ok() and exists (select 1 from public.therapists where user_id = _uid and active)
$$;

-- audit_role must classify staff even at aal1 (it is a label, not a permission)
create or replace function public.audit_role(_uid uuid) returns text language sql stable security definer set search_path to 'public' as $$
  select case when _uid is null then 'system'
    when exists(select 1 from public.platform_admins where user_id=_uid) then 'admin'
    when exists(select 1 from public.org_members where user_id=_uid and role='client_admin') then 'admin'
    when exists(select 1 from public.therapists where user_id=_uid and active) then 'partner'
    else 'member' end
$$;

-- Caller's own staff roles regardless of MFA level, so the app can send staff to enrollment. Reveals only the caller's role.
create or replace function public.my_staff_roles() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'admin', exists(select 1 from public.platform_admins where user_id = auth.uid()) or exists(select 1 from public.org_members where user_id = auth.uid() and role = 'client_admin'),
    'partner', exists(select 1 from public.therapists where user_id = auth.uid() and active))
$$;
revoke execute on function public.my_staff_roles() from public, anon;
grant execute on function public.my_staff_roles() to authenticated, service_role;

create or replace function public.partner_set_time_off(_date date, _off boolean) returns void language plpgsql security definer set search_path to 'public' as $function$
declare t public.therapists;
begin
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
  select * into t from public.therapists where user_id = auth.uid() and active;
  if not found then raise exception 'Forbidden'; end if;
  delete from public.therapist_overrides where therapist_id = t.id and date = _date;
  if _off then insert into public.therapist_overrides(org_id, therapist_id, date, hours) values (t.org_id, t.id, _date, '[]'::jsonb); end if;
end $function$;

create or replace function public.partner_update_availability(_weekly jsonb, _tz text, _meeting_url text) returns void language plpgsql security definer set search_path to 'public' as $function$
declare t public.therapists;
begin
  if not public.mfa_ok() then raise exception 'Two-step verification required'; end if;
  select * into t from public.therapists where user_id = auth.uid() and active;
  if not found then raise exception 'Forbidden'; end if;
  if _meeting_url is not null and _meeting_url <> '' and _meeting_url !~ '^https://' then raise exception 'Meeting link must start with https://'; end if;
  update public.therapists set weekly_hours = coalesce(_weekly, weekly_hours), timezone = coalesce(nullif(_tz,''), timezone), updated_at = now() where id = t.id;
  insert into public.therapist_links(therapist_id, org_id, meeting_url, updated_at) values (t.id, t.org_id, nullif(_meeting_url,''), now())
    on conflict (therapist_id) do update set meeting_url = excluded.meeting_url, updated_at = now();
end $function$;

create or replace function public.partner_sessions(_from timestamp with time zone, _to timestamp with time zone)
 returns table(id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, status session_status, session_type text, client_name text, client_email text, join_url text, is_test boolean, paid boolean, therapist_amount_cents integer)
 language sql stable security definer set search_path to 'public' as $function$
  select s.id, s.starts_at, s.ends_at, s.status, st.name,
    nullif(trim(coalesce(p.first_name,'') || ' ' || coalesce(left(p.last_name,1) || '.','')), ''),
    p.email, coalesce(s.join_url, tl.meeting_url), s.is_test, s.paid_payment_id is not null, s.therapist_amount_cents
  from public.sessions s
  join public.therapists t on t.id = s.therapist_id and t.user_id = auth.uid() and t.active
  left join public.session_types st on st.id = s.session_type_id
  left join public.profiles p on p.id = s.member_user_id
  left join public.therapist_links tl on tl.therapist_id = t.id
  where public.mfa_ok() and s.starts_at >= _from and s.starts_at < _to
  order by s.starts_at
$function$;

-- Partners may read their own therapist row only once verified
drop policy if exists "partner reads own therapist row" on public.therapists;
create policy "partner reads own therapist row" on public.therapists for select to authenticated using (user_id = auth.uid() and public.mfa_ok());

-- 2. Sign-in throttling keyed on IP+account and per IP. Server-only.
create table public.auth_throttle (
  key text primary key,
  failures integer not null default 0,
  window_start timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
grant all on public.auth_throttle to service_role;
alter table public.auth_throttle enable row level security;
comment on table public.auth_attempts is 'DEPRECATED: replaced by auth_throttle (IP+account keyed)';

-- 4. Scheduled jobs
create table public.job_runs (
  job text primary key,
  last_run_at timestamptz,
  ok boolean,
  result jsonb not null default '{}'::jsonb,
  trigger text
);
grant select on public.job_runs to authenticated;
grant all on public.job_runs to service_role;
alter table public.job_runs enable row level security;
create policy "admins read job runs" on public.job_runs for select to authenticated
  using (public.is_org_admin(auth.uid(), (select id from public.organizations where slug = 'healing-broken-trust')));

create or replace function public.record_job_run(_job text, _ok boolean, _result jsonb, _trigger text) returns void language sql security definer set search_path to 'public' as $$
  insert into public.job_runs(job, last_run_at, ok, result, trigger) values (_job, now(), _ok, coalesce(_result,'{}'::jsonb), _trigger)
  on conflict (job) do update set last_run_at = now(), ok = excluded.ok, result = excluded.result, trigger = excluded.trigger
$$;
revoke execute on function public.record_job_run(text, boolean, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_job_run(text, boolean, jsonb, text) to service_role;

create or replace function public.run_mend_retention_job(_trigger text default 'schedule') returns integer language plpgsql security definer set search_path to 'public' as $$
declare n integer;
begin
  n := public.mend_retention_cleanup();
  perform public.record_job_run('mend_retention', true, jsonb_build_object('deleted', n), _trigger);
  return n;
exception when others then
  perform public.record_job_run('mend_retention', false, jsonb_build_object('error', left(sqlerrm, 200)), _trigger);
  return 0;
end $$;
revoke execute on function public.run_mend_retention_job(text) from public, anon, authenticated;
grant execute on function public.run_mend_retention_job(text) to service_role;

-- Token the database uses to call the outbox endpoint. Never readable by app roles.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.cron_tokens (name text primary key, token text not null, created_at timestamptz not null default now());
insert into private.cron_tokens(name, token) values ('ghl_outbox', encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;

create or replace function public.verify_cron_token(_name text, _token text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from private.cron_tokens where name = _name and token = _token)
$$;
revoke execute on function public.verify_cron_token(text, text) from public, anon, authenticated;
grant execute on function public.verify_cron_token(text, text) to service_role;

-- 7. Audit test flag (derived from QA fixtures), append-only preserved
alter table public.audit_log add column is_test boolean not null default false;
create index audit_log_is_test_created on public.audit_log(is_test, created_at desc);

create or replace function public.audit_mark_test() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  NEW.is_test := coalesce(NEW.is_test, false)
    or exists(select 1 from public.profiles p where p.id = NEW.actor_id and p.email like 'qa-%@hbt.example')
    or (NEW.record_id ~ '^[0-9a-f-]{36}$' and (
         exists(select 1 from public.profiles p where p.id::text = NEW.record_id and p.email like 'qa-%@hbt.example')
      or (NEW.record_type = 'sessions' and exists(select 1 from public.sessions s where s.id::text = NEW.record_id and (s.is_test or s.ghl_appointment_id like 'qa-%')))
      or (NEW.record_type = 'therapists' and exists(select 1 from public.therapists t where t.id::text = NEW.record_id and t.display_name ilike 'QA %'))
      or (NEW.record_type = 'payroll_payments' and exists(select 1 from public.payroll_payments pp join public.therapists t on t.id = pp.therapist_id where pp.id::text = NEW.record_id and t.display_name ilike 'QA %'))));
  return NEW;
end $$;
revoke execute on function public.audit_mark_test() from public, anon, authenticated;
create trigger audit_log_mark_test before insert on public.audit_log for each row execute function public.audit_mark_test();