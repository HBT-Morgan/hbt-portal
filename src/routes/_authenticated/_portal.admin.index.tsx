import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { SupportSettings } from "@/components/portal/admin/AdminSettings";

export const Route = createFileRoute("/_authenticated/_portal/admin/")({
  head: () => ({ meta: [{ title: "Admin dashboard" }] }),
  component: Dashboard,
});

function Dashboard() {
  const { org } = useOrg();
  const { data } = useQuery({
    queryKey: ["admin-dash", org.id],
    queryFn: async () => {
      const [members, courses, enrollments, lessons, progress] = await Promise.all([
        supabase.from("org_members").select("user_id", { count: "exact" }).eq("org_id", org.id).eq("role", "member"),
        supabase.from("courses").select("id, title, status").eq("org_id", org.id).order("position"),
        supabase.from("course_enrollments").select("course_id, user_id").eq("org_id", org.id).eq("access_status", "active"),
        supabase.from("lessons").select("id, course_id").eq("org_id", org.id).eq("status", "published"),
        supabase.from("lesson_progress").select("course_id, user_id, lesson_id, completed_at, last_viewed_at").eq("org_id", org.id),
      ]);
      const weekAgo = Date.now() - 7 * 864e5;
      const active7 = new Set((progress.data ?? []).filter((p) => new Date(p.last_viewed_at).getTime() > weekAgo).map((p) => p.user_id)).size;
      let totalCompletions = 0;
      const rows = (courses.data ?? []).map((c) => {
        const lessonIds = new Set((lessons.data ?? []).filter((l) => l.course_id === c.id).map((l) => l.id));
        const enrolled = (enrollments.data ?? []).filter((e) => e.course_id === c.id).map((e) => e.user_id);
        let completedMembers = 0;
        let sumPct = 0;
        for (const u of enrolled) {
          const done = (progress.data ?? []).filter((p) => p.user_id === u && p.completed_at && lessonIds.has(p.lesson_id)).length;
          const pct = lessonIds.size ? done / lessonIds.size : 0;
          sumPct += pct;
          if (lessonIds.size && done >= lessonIds.size) completedMembers++;
        }
        totalCompletions += completedMembers;
        return {
          ...c,
          enrolled: enrolled.length,
          completedMembers,
          avg: enrolled.length ? Math.round((sumPct / enrolled.length) * 100) : 0,
        };
      });
      return {
        members: members.count ?? 0,
        courses: rows.length,
        enrollments: enrollments.data?.length ?? 0,
        active7,
        totalCompletions,
        rows,
      };
    },
  });

  const stats = [
    ["Members", data?.members],
    ["Courses", data?.courses],
    ["Active enrollments", data?.enrollments],
    ["Active last 7 days", data?.active7],
    ["Course completions", data?.totalCompletions],
  ] as const;

  return (
    <div>
      <h1 className="text-3xl font-semibold">Dashboard</h1>
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        {stats.map(([label, v]) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold">{v ?? "-"}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-muted-foreground">
            <tr><th className="p-3">Course</th><th className="p-3">Status</th><th className="p-3">Enrolled</th><th className="p-3">Avg. progress</th><th className="p-3">Completed</th></tr>
          </thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="p-3 font-medium">{r.title}</td>
                <td className="p-3 capitalize">{r.status}</td>
                <td className="p-3">{r.enrolled}</td>
                <td className="p-3">{r.avg}%</td>
                <td className="p-3">{r.completedMembers}</td>
              </tr>
            ))}
            {data?.rows.length === 0 && <tr><td className="p-3 text-muted-foreground" colSpan={5}>No courses yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <SupportSettings />
    </div>
  );
}
