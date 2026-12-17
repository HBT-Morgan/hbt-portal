
create type public.org_role as enum ('client_admin','member');
create type public.pub_status as enum ('draft','published');
create type public.access_status as enum ('active','revoked');
create type public.access_source as enum ('manual','ghl','migration','api');
create type public.video_type as enum ('none','upload','embed');

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  logo_url text,
  primary_color text default '#1f3a5f',
  support_email text,
  created_at timestamptz not null default now()
);
grant select on public.organizations to anon, authenticated;
grant insert, update, delete on public.organizations to authenticated;
grant all on public.organizations to service_role;

create table public.platform_admins (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);
grant select on public.platform_admins to authenticated;
grant all on public.platform_admins to service_role;

create table public.profiles (
  id uuid primary key,
  email text not null,
  first_name text,
  last_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_idx on public.profiles (lower(email));
grant select, insert, update on public.profiles to authenticated;
grant all on public.profiles to service_role;

create table public.org_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null,
  role public.org_role not null default 'member',
  ghl_contact_id text,
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);
grant select, insert, update, delete on public.org_members to authenticated;
grant all on public.org_members to service_role;

create table public.org_integrations (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  webhook_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);
grant select, update on public.org_integrations to authenticated;
grant all on public.org_integrations to service_role;

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null,
  title text not null,
  description text,
  thumbnail_url text,
  status public.pub_status not null default 'draft',
  show_when_locked boolean not null default false,
  purchase_url text,
  price_text text,
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);
grant select, insert, update, delete on public.courses to authenticated;
grant all on public.courses to service_role;

create table public.modules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.modules to authenticated;
grant all on public.modules to service_role;

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  module_id uuid not null references public.modules(id) on delete cascade,
  title text not null,
  content text,
  video_type public.video_type not null default 'none',
  video_url text,
  status public.pub_status not null default 'draft',
  position int not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.lessons to authenticated;
grant all on public.lessons to service_role;

create table public.lesson_resources (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  name text not null,
  file_path text,
  external_url text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.lesson_resources to authenticated;
grant all on public.lesson_resources to service_role;

create table public.course_enrollments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  user_id uuid not null,
  access_status public.access_status not null default 'active',
  access_source public.access_source not null default 'manual',
  enrolled_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, user_id)
);
grant select, insert, update, delete on public.course_enrollments to authenticated;
grant all on public.course_enrollments to service_role;

create table public.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  user_id uuid not null,
  completed_at timestamptz,
  last_viewed_at timestamptz not null default now(),
  unique (lesson_id, user_id)
);
grant select, insert, update on public.lesson_progress to authenticated;
grant all on public.lesson_progress to service_role;

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  action text,
  email text,
  course_identifier text,
  status text not null,
  message text,
  payload jsonb,
  created_at timestamptz not null default now()
);
grant select on public.webhook_events to authenticated;
grant all on public.webhook_events to service_role;

create or replace function public.is_super_admin(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = _uid)
$$;

create or replace function public.is_org_admin(_uid uuid, _org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin(_uid) or exists (
    select 1 from public.org_members where user_id = _uid and org_id = _org and role = 'client_admin')
$$;

create or replace function public.is_org_member(_uid uuid, _org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.org_members where user_id = _uid and org_id = _org)
$$;

create or replace function public.has_course_access(_uid uuid, _course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.course_enrollments
    where user_id = _uid and course_id = _course and access_status = 'active')
$$;

create or replace function public.can_view_profile(_viewer uuid, _profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select _viewer = _profile or public.is_super_admin(_viewer) or exists (
    select 1 from public.org_members a join public.org_members m on m.org_id = a.org_id
    where a.user_id = _viewer and a.role = 'client_admin' and m.user_id = _profile)
$$;

create or replace function public.claim_super_admin() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.platform_admins) then return false; end if;
  insert into public.platform_admins(user_id) values (auth.uid());
  return true;
end $$;
grant execute on function public.claim_super_admin() to authenticated;

create or replace function public.super_admin_exists() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins)
$$;
grant execute on function public.super_admin_exists() to authenticated;

create or replace function public.create_org_integration() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.org_integrations(org_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger organizations_integration after insert on public.organizations
for each row execute function public.create_org_integration();

alter table public.organizations enable row level security;
create policy "orgs public read" on public.organizations for select to anon, authenticated using (true);
create policy "super creates orgs" on public.organizations for insert to authenticated with check (public.is_super_admin(auth.uid()));
create policy "admins update org" on public.organizations for update to authenticated using (public.is_org_admin(auth.uid(), id));
create policy "super deletes orgs" on public.organizations for delete to authenticated using (public.is_super_admin(auth.uid()));

alter table public.platform_admins enable row level security;
create policy "read platform role" on public.platform_admins for select to authenticated using (user_id = auth.uid() or public.is_super_admin(auth.uid()));

alter table public.profiles enable row level security;
create policy "view profiles" on public.profiles for select to authenticated using (public.can_view_profile(auth.uid(), id));
create policy "insert own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid());

alter table public.org_members enable row level security;
create policy "members read" on public.org_members for select to authenticated using (user_id = auth.uid() or public.is_org_admin(auth.uid(), org_id));
create policy "admins insert members" on public.org_members for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "admins update members" on public.org_members for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "admins delete members" on public.org_members for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.org_integrations enable row level security;
create policy "admins read integ" on public.org_integrations for select to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "admins update integ" on public.org_integrations for update to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.courses enable row level security;
create policy "courses read" on public.courses for select to authenticated using (
  public.is_org_admin(auth.uid(), org_id) or (
    public.is_org_member(auth.uid(), org_id) and status = 'published'
    and (show_when_locked or public.has_course_access(auth.uid(), id))));
create policy "courses admin insert" on public.courses for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "courses admin update" on public.courses for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "courses admin delete" on public.courses for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.modules enable row level security;
create policy "modules read" on public.modules for select to authenticated using (
  public.is_org_admin(auth.uid(), org_id) or public.has_course_access(auth.uid(), course_id));
create policy "modules admin insert" on public.modules for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "modules admin update" on public.modules for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "modules admin delete" on public.modules for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.lessons enable row level security;
create policy "lessons read" on public.lessons for select to authenticated using (
  public.is_org_admin(auth.uid(), org_id) or (status = 'published' and public.has_course_access(auth.uid(), course_id)));
create policy "lessons admin insert" on public.lessons for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "lessons admin update" on public.lessons for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "lessons admin delete" on public.lessons for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.lesson_resources enable row level security;
create policy "res read" on public.lesson_resources for select to authenticated using (
  public.is_org_admin(auth.uid(), org_id) or public.has_course_access(auth.uid(), course_id));
create policy "res admin insert" on public.lesson_resources for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "res admin update" on public.lesson_resources for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "res admin delete" on public.lesson_resources for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.course_enrollments enable row level security;
create policy "enroll read" on public.course_enrollments for select to authenticated using (user_id = auth.uid() or public.is_org_admin(auth.uid(), org_id));
create policy "enroll admin insert" on public.course_enrollments for insert to authenticated with check (public.is_org_admin(auth.uid(), org_id));
create policy "enroll admin update" on public.course_enrollments for update to authenticated using (public.is_org_admin(auth.uid(), org_id));
create policy "enroll admin delete" on public.course_enrollments for delete to authenticated using (public.is_org_admin(auth.uid(), org_id));

alter table public.lesson_progress enable row level security;
create policy "progress read" on public.lesson_progress for select to authenticated using (user_id = auth.uid() or public.is_org_admin(auth.uid(), org_id));
create policy "progress insert own" on public.lesson_progress for insert to authenticated with check (user_id = auth.uid() and public.has_course_access(auth.uid(), course_id));
create policy "progress update own" on public.lesson_progress for update to authenticated using (user_id = auth.uid());

alter table public.webhook_events enable row level security;
create policy "events admin read" on public.webhook_events for select to authenticated using (public.is_org_admin(auth.uid(), org_id));

create policy "branding admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
create policy "branding admin update" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
create policy "branding admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));

create policy "lesson files read" on storage.objects for select to authenticated
  using (bucket_id = 'lesson-files' and (
    public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid)
    or public.has_course_access(auth.uid(), ((storage.foldername(name))[2])::uuid)));
create policy "lesson files admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'lesson-files' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
create policy "lesson files admin update" on storage.objects for update to authenticated
  using (bucket_id = 'lesson-files' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
create policy "lesson files admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lesson-files' and public.is_org_admin(auth.uid(), ((storage.foldername(name))[1])::uuid));
