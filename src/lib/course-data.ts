import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { courseProgress, orderLessons } from "./portal";

/** Loads a course (by slug) with its ordered modules/lessons and the member's progress. */
export function useCourseData(orgId: string, courseSlug: string, userId: string) {
  return useQuery({
    queryKey: ["course", orgId, courseSlug, userId],
    queryFn: async () => {
      const { data: course } = await supabase.from("courses").select("*").eq("org_id", orgId).eq("slug", courseSlug).maybeSingle();
      if (!course) return null;
      const [{ data: enr }, { data: modules }, { data: lessons }, { data: progress }] = await Promise.all([
        supabase.from("course_enrollments").select("access_status").eq("course_id", course.id).eq("user_id", userId).maybeSingle(),
        supabase.from("modules").select("*").eq("course_id", course.id).order("position"),
        supabase.from("lessons").select("*").eq("course_id", course.id).eq("status", "published"),
        supabase.from("lesson_progress").select("*").eq("course_id", course.id).eq("user_id", userId),
      ]);
      const mods = modules ?? [];
      const ordered = orderLessons(mods, lessons ?? []);
      const p = courseProgress(ordered.map((l) => l.id), progress ?? []);
      const hasAccess = enr?.access_status === "active";
      return {
        course,
        hasAccess,
        modules: mods.map((m) => ({ ...m, lessons: ordered.filter((l) => l.module_id === m.id) })).filter((m) => m.lessons.length),
        ordered,
        progress: p,
        next: ordered.find((l) => !p.done.has(l.id)) ?? ordered[0],
      };
    },
  });
}
