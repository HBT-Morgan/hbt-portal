-- Public Healing Guide website widget: settings, visitors, anonymous sessions and messages.

create table public.guide_widget_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  enabled boolean not null default true,
  public_key text not null default replace(gen_random_uuid()::text, '-', ''),
  allowed_domains text[] not null default array['healingbrokentrust.com', 'www.healingbrokentrust.com'],
  free_questions integer not null default 3,
  identified_daily_limit integer not null default 25,
  global_daily_cap integer not null default 500,
  lead_tag text not null default 'website: healing guide lead',
  updated_at timestamptz not null default now()
);
grant select on public.guide_widget_settings to authenticated;
grant all on public.guide_widget_settings to service_role;
alter table public.guide_widget_settings enable row level security;
create policy "admins read widget settings" on public.guide_widget_settings for select to authenticated using (public.is_org_admin(auth.uid(), org_id));

create table public.guide_visitors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  first_name text,
  last_name text,
  phone text,
  consent_at timestamptz not null default now(),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  utm jsonb not null default '{}',
  landing_page text,
  ghl_contact_id text,
  member_user_id uuid,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
grant all on public.guide_visitors to service_role;
alter table public.guide_visitors enable row level security;

create table public.guide_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  token text not null unique,
  visitor_id uuid references public.guide_visitors(id) on delete set null,
  domain text,
  ip_hash text,
  question_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant all on public.guide_sessions to service_role;
alter table public.guide_sessions enable row level security;

create table public.guide_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  session_id uuid not null references public.guide_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  sources jsonb not null default '[]',
  safety_category text,
  created_at timestamptz not null default now()
);
grant all on public.guide_messages to service_role;
alter table public.guide_messages enable row level security;

-- Visitor deletion requests reuse the existing admin task flow.
alter table public.deletion_requests alter column user_id drop not null;
alter table public.deletion_requests add column visitor_id uuid references public.guide_visitors(id) on delete set null;
alter table public.deletion_requests add column visitor_email text;

-- Seed widget settings and the lead event mapping for HBT.
insert into public.guide_widget_settings (org_id)
select id from public.organizations where slug = 'healing-broken-trust'
on conflict (org_id) do nothing;

insert into public.ghl_event_mappings (org_id, event, add_tags, remove_tags, enabled)
select id, 'website_lead_captured', array['website: healing guide lead'], array[]::text[], true
from public.organizations where slug = 'healing-broken-trust'
on conflict (org_id, event) do nothing;

-- Widget retention: anonymous sessions after 7 days; identified sessions follow the Mend retention setting.
create or replace function public.guide_widget_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer := 0; d integer;
begin
  with gone as (
    delete from public.guide_sessions
    where visitor_id is null and created_at < now() - interval '7 days'
    returning id
  ) select count(*) into n from gone;
  select coalesce(max(mend_retention_days), 90) into d from public.security_settings;
  with gone as (
    delete from public.guide_sessions
    where visitor_id is not null and created_at < now() - make_interval(days => d)
    returning id
  ) select n + count(*) into n from gone;
  return n;
end $$;

create or replace function public.run_mend_retention_job(_trigger text default 'schedule')
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer; w integer;
begin
  n := public.mend_retention_cleanup();
  w := public.guide_widget_retention();
  perform public.record_job_run('mend_retention', true, jsonb_build_object('deleted', n, 'widget_deleted', w), _trigger);
  return n + w;
exception when others then
  perform public.record_job_run('mend_retention', false, jsonb_build_object('error', left(sqlerrm, 200)), _trigger);
  return 0;
end $$;