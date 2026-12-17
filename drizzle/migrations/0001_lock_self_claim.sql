revoke execute on function public.claim_super_admin() from authenticated, anon, public;
revoke execute on function public.super_admin_exists() from authenticated, anon, public;
-- At most one bootstrap race winner: a singleton guard column.
alter table public.platform_admins add column if not exists bootstrap boolean;
create unique index if not exists platform_admins_single_bootstrap on public.platform_admins (bootstrap) where bootstrap;
-- Enrollment/progress rows must belong to the same org as their course.
create or replace function public.enforce_course_org() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.courses where id = new.course_id and org_id = new.org_id) then
    raise exception 'course does not belong to organization';
  end if;
  return new;
end $$;
create trigger enrollments_course_org before insert or update on public.course_enrollments for each row execute function public.enforce_course_org();
create trigger progress_course_org before insert or update on public.lesson_progress for each row execute function public.enforce_course_org();
create trigger modules_course_org before insert or update on public.modules for each row execute function public.enforce_course_org();
create trigger lessons_course_org before insert or update on public.lessons for each row execute function public.enforce_course_org();
create trigger resources_course_org before insert or update on public.lesson_resources for each row execute function public.enforce_course_org();
-- Progress: lesson must belong to course; members can't forge progress on courses they lost access to.
create or replace function public.enforce_lesson_course() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.lessons where id = new.lesson_id and course_id = new.course_id) then
    raise exception 'lesson does not belong to course';
  end if;
  return new;
end $$;
create trigger progress_lesson_course before insert or update on public.lesson_progress for each row execute function public.enforce_lesson_course();
create trigger resources_lesson_course before insert or update on public.lesson_resources for each row execute function public.enforce_lesson_course();
drop policy "progress update own" on public.lesson_progress;
create policy "progress update own" on public.lesson_progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.has_course_access(auth.uid(), course_id));
-- Members must not be able to change their own org_id/user_id rows beyond admin scope (with check mirrors using).
drop policy "admins update members" on public.org_members;
create policy "admins update members" on public.org_members for update to authenticated
  using (public.is_org_admin(auth.uid(), org_id)) with check (public.is_org_admin(auth.uid(), org_id));
drop policy "enroll admin update" on public.course_enrollments;
create policy "enroll admin update" on public.course_enrollments for update to authenticated
  using (public.is_org_admin(auth.uid(), org_id)) with check (public.is_org_admin(auth.uid(), org_id));
