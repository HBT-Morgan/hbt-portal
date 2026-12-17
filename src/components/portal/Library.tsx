import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Lock, PlayCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { courseProgress, orderLessons, useOrg } from "@/lib/portal";
import { Thumb } from "@/components/portal/Thumb";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

import { useMemberAccess } from "@/lib/access";

export function Library({ showGreeting = true }: { showGreeting?: boolean }) {
  const { org, userId, firstName } = useOrg();
  const access = useMemberAccess(org.id, userId);

  const { data, isPending: isLoading } = useQuery({
    queryKey: ["library", org.id, userId, access.data ? [...access.data.courses].join() : ""],
    enabled: !!access.data,
    queryFn: async () => {
      const [courses, enrollments, modules, lessons, progress] = await Promise.all([
        supabase.from("courses").select("*").eq("org_id", org.id).eq("status", "published").order("position"),
        supabase.from("course_enrollments").select("course_id").eq("org_id", org.id).eq("user_id", userId).eq("access_status", "active"),
        supabase.from("modules").select("id, title, position, course_id").eq("org_id", org.id),
        supabase.from("lessons").select("*").eq("org_id", org.id).eq("status", "published"),
        supabase.from("lesson_progress").select("*").eq("org_id", org.id).eq("user_id", userId).order("last_viewed_at", { ascending: false }),
      ]);
      const enrolled = new Set([...(enrollments.data ?? []).map((e) => e.course_id), ...(access.data?.courses ?? [])]);
      const mods = modules.data ?? [];
      const all = courses.data ?? [];
      const mine = all.filter((c) => enrolled.has(c.id)).map((c) => {
        const ordered = orderLessons(mods.filter((m) => m.course_id === c.id), (lessons.data ?? []).filter((l) => l.course_id === c.id));
        const p = courseProgress(ordered.map((l) => l.id), progress.data ?? []);
        const next = ordered.find((l) => !p.done.has(l.id)) ?? ordered[0];
        return { course: c, ...p, next, started: (progress.data ?? []).some((x) => x.course_id === c.id) };
      });
      const locked = all.filter((c) => !enrolled.has(c.id) && c.show_when_locked);
      const recent = (progress.data ?? []).find((p) => enrolled.has(p.course_id));
      const cont = recent ? mine.find((m) => m.course.id === recent.course_id) : undefined;
      const contModule = cont?.next ? mods.find((m) => m.id === cont.next!.module_id) : undefined;
      return { mine, locked, cont: cont && cont.percent < 100 ? cont : undefined, contModule };
    },
  });

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-4xl font-semibold">{showGreeting ? (firstName ? `Welcome back, ${firstName}` : "Welcome back") : "MasterClass"}</h1>

      {isLoading && <p className="mt-8 text-muted-foreground">Loading your courses…</p>}

      {data?.cont?.next && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Continue learning</h2>
          <Link
            to="/masterclass/$courseSlug/l/$lessonId"
            params={{ courseSlug: data.cont.course.slug, lessonId: data.cont.next.id }}
            className="mt-3 flex items-center gap-5 rounded-2xl border bg-card p-5 transition hover:border-primary"
          >
            <Thumb course={data.cont.course} className="h-20 w-32 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{data.cont.course.title.replace(/Masterclass/g, "MasterClass")}</p>
              {data.contModule && <p className="text-sm text-muted-foreground">{data.contModule.title}</p>}
              <p className="text-sm">{data.cont.next.title}</p>
            </div>
            <span className="hidden items-center gap-2 text-sm font-semibold text-primary sm:flex">
              Continue lesson <PlayCircle className="h-5 w-5" />
            </span>
          </Link>
        </section>
      )}

      {data && (
        <section className="mt-12">
          <h2 className="text-2xl font-semibold">My MasterClasses</h2>
          {data.mine.length === 0 ? (
            <p className="mt-4 text-muted-foreground">You don't have any courses yet.</p>
          ) : (
            <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {data.mine.map((m) => (
                <div key={m.course.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card">
                  <Thumb course={m.course} className="aspect-video w-full" />
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="text-lg font-semibold">{m.course.title.replace(/Masterclass/g, "MasterClass")}</h3>
                    {m.course.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{m.course.description}</p>}
                    <div className="mt-auto pt-5">
                      <div className="mb-2 flex justify-between text-xs text-muted-foreground">
                        <span>{m.percent}% complete</span>
                        <span>{m.completed} / {m.total} lessons</span>
                      </div>
                      <Progress value={m.percent} className="h-1.5" />
                      <Button asChild className="mt-4 w-full">
                        <Link to="/masterclass/$courseSlug" params={{ courseSlug: m.course.slug }}>
                          {m.percent === 100 ? "Review course" : m.started ? "Continue course" : "Start course"}
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {data && data.locked.length > 0 && (
        <section className="mt-14">
          <h2 className="text-2xl font-semibold">More MasterClasses</h2>
          <div className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {data.locked.map((c) => (
              <div key={c.id} className="flex flex-col overflow-hidden rounded-2xl border bg-card">
                <div className="relative">
                  <Thumb course={c} className="aspect-video w-full opacity-70 grayscale-[40%]" />
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-background/90 px-2.5 py-1 text-xs font-semibold">
                    <Lock className="h-3 w-3" /> Locked
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h3 className="text-lg font-semibold">{c.title.replace(/Masterclass/g, "MasterClass")}</h3>
                  {c.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>}
                  <div className="mt-auto pt-5">
                    {c.price_text && <p className="mb-2 text-sm font-semibold">{c.price_text}</p>}
                    {(c.purchase_url ?? access.data?.productForCourse(c.id)?.purchase_url) ? (
                      <Button asChild variant="outline" className="w-full">
                        <a href={(c.purchase_url ?? access.data?.productForCourse(c.id)?.purchase_url)!} target="_blank" rel="noopener noreferrer">Unlock course</a>
                      </Button>
                    ) : (
                      <Button variant="outline" className="w-full" disabled>Coming soon</Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

