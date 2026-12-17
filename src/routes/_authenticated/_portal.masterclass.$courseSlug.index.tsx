import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2, Circle, Lock } from "lucide-react";
import { useOrg } from "@/lib/portal";
import { useCourseData } from "@/lib/course-data";
import { Thumb } from "@/components/portal/Thumb";
import { LessonThumb } from "@/components/portal/LessonThumb";
import { useLessonThumbs } from "@/lib/lesson-media";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export const Route = createFileRoute("/_authenticated/_portal/masterclass/$courseSlug/")({
  head: () => ({ meta: [{ title: "MasterClass | Healing Broken Trust Portal" }] }),
  component: CoursePage,
});

function CoursePage() {
  const { courseSlug } = Route.useParams();
  const { org, userId, isAdmin } = useOrg();
  const { data, isLoading } = useCourseData(org.id, courseSlug, userId);
  const thumbs = useLessonThumbs(data && (data.hasAccess || isAdmin) ? data.ordered : []);

  if (isLoading) return <div className="p-10 text-muted-foreground">Loading…</div>;
  if (!data) return <div className="p-10">Course not found.</div>;
  const { course, hasAccess, progress, next, modules, ordered } = data;
  const canView = hasAccess || isAdmin;

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link to="/masterclass" className="text-sm text-muted-foreground hover:text-foreground">← All MasterClasses</Link>
      <div className="mt-6 grid gap-8 md:grid-cols-[1fr_280px]">
        <div>
          <h1 className="text-4xl font-semibold">{course.title.replace(/Masterclass/g, "MasterClass")}</h1>
          {course.description && <p className="mt-3 text-muted-foreground">{course.description}</p>}
          {canView ? (
            <div className="mt-6">
              <div className="mb-2 flex justify-between text-sm text-muted-foreground">
                <span>{progress.percent}% complete</span>
                <span>{progress.completed} / {progress.total} lessons</span>
              </div>
              <Progress value={progress.percent} className="h-2" />
              {next && (
                <Button asChild size="lg" className="mt-6">
                  <Link to="/masterclass/$courseSlug/l/$lessonId" params={{ courseSlug, lessonId: next.id }}>
                    {progress.completed === 0 ? "Start MasterClass" : progress.percent === 100 ? "Review MasterClass" : "Continue MasterClass"}
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <div className="mt-6 rounded-xl border bg-card p-5">
              <p className="flex items-center gap-2 font-semibold"><Lock className="h-4 w-4" /> This MasterClass is locked</p>
              {course.price_text && <p className="mt-1 text-sm">{course.price_text}</p>}
              {course.purchase_url && (
                <Button asChild className="mt-4">
                  <a href={course.purchase_url} target="_blank" rel="noopener noreferrer">Unlock MasterClass</a>
                </Button>
              )}
            </div>
          )}
        </div>
        <Thumb course={course} className="aspect-video w-full rounded-xl" />
      </div>

      {canView && (
        <div className="mt-12 space-y-6">
          {modules.map((m) => (
            <section key={m.id} className="rounded-2xl border bg-card">
              <h2 className="border-b px-5 py-4 text-lg font-semibold">{m.title}</h2>
              <ul>
                {m.lessons.map((l) => (
                  <li key={l.id}>
                    <Link
                      to="/masterclass/$courseSlug/l/$lessonId"
                      params={{ courseSlug, lessonId: l.id }}
                      className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-accent"
                    >
                      {progress.done.has(l.id) ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <LessonThumb url={thumbs[l.id]} number={ordered.indexOf(l) + 1} title={l.title} className="w-20 sm:w-28" />
                      <span className="min-w-0 break-words">{l.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {modules.length === 0 && <p className="text-muted-foreground">Lessons are coming soon.</p>}
        </div>
      )}
    </main>
  );
}
