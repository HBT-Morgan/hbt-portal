import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { lessonHtml, previewKey, type LessonPreviewDraft } from "@/lib/lesson-content";
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Download, ExternalLink, PlayCircle } from "lucide-react";
import { AudioPlayer } from "@/components/portal/AudioPlayer";
import { isAudioPath, signLessonHtml, signPaths } from "@/lib/lesson-media";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { signedFileUrl, toEmbedUrl, useOrg } from "@/lib/portal";
import { useCourseData } from "@/lib/course-data";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export const Route = createFileRoute("/_authenticated/_portal/masterclass/$courseSlug/l/$lessonId")({
  validateSearch: (s: Record<string, unknown>): { preview?: 1 } =>
    s["preview"] === 1 || s["preview"] === "1" ? { preview: 1 } : {},
  head: () => ({ meta: [{ title: "MasterClass Lesson | Healing Broken Trust Portal" }] }),
  component: LessonPage,
});

function LessonPage() {
  const { courseSlug, lessonId } = Route.useParams();
  const { preview: previewParam } = Route.useSearch();
  const { org, userId, isAdmin } = useOrg();
  const preview = !!previewParam && isAdmin; // members ignore ?preview=1
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useCourseData(org.id, courseSlug, userId);
  const [saving, setSaving] = useState(false);

  // Admin preview: load the lesson even if unpublished (RLS only returns drafts to admins),
  // then overlay unsaved editor values passed from the Edit lesson dialog.
  const { data: previewLesson } = useQuery({
    queryKey: ["lesson-preview", lessonId],
    enabled: preview,
    queryFn: async () => (await supabase.from("lessons").select("*").eq("id", lessonId).maybeSingle()).data,
  });
  const [draft, setDraft] = useState<LessonPreviewDraft | null>(null);
  useEffect(() => {
    if (!preview) return;
    try { const raw = localStorage.getItem(previewKey(lessonId)); setDraft(raw ? JSON.parse(raw) : null); } catch { setDraft(null); }
  }, [preview, lessonId]);

  const baseLesson = preview ? previewLesson ?? undefined : data?.ordered.find((l) => l.id === lessonId);
  const lesson = baseLesson && draft ? { ...baseLesson, ...draft, video_type: draft.video_type as typeof baseLesson.video_type } : baseLesson;
  const cleanHtml = useMemo(() => (lesson?.content ? lessonHtml(lesson.content) : ""), [lesson?.content]);
  // Images are private: signed URLs are issued only now, after RLS has confirmed access.
  const { data: html } = useQuery({ queryKey: ["lesson-html", cleanHtml], enabled: !!cleanHtml, queryFn: () => signLessonHtml(cleanHtml), staleTime: 30 * 60 * 1000 });
  const idx = data?.ordered.findIndex((l) => l.id === lessonId) ?? -1;
  const prev = idx > 0 ? data?.ordered[idx - 1] : undefined;
  const next = data && idx >= 0 ? data.ordered[idx + 1] : undefined;

  const { data: resources } = useQuery({
    queryKey: ["resources", lessonId],
    enabled: !!lesson,
    queryFn: async () => (await supabase.from("lesson_resources").select("*").eq("lesson_id", lessonId).order("position")).data ?? [],
  });

  const { data: videoSrc } = useQuery({
    queryKey: ["video", lessonId, lesson?.video_type, lesson?.video_url],
    enabled: !!lesson?.video_url && lesson.video_type !== "none",
    queryFn: async () =>
      lesson!.video_type === "upload" ? await signedFileUrl(lesson!.video_url!) : toEmbedUrl(lesson!.video_url!),
  });

  const { data: audioSrc } = useQuery({
    queryKey: ["lesson-audio", lesson?.audio_path],
    enabled: !!lesson?.audio_path,
    queryFn: async () => (await signPaths([lesson!.audio_path!]))[lesson!.audio_path!] ?? null,
  });
  const { data: myProgress } = useQuery({
    queryKey: ["lesson-pos", lessonId, userId],
    enabled: !!lesson && !preview,
    queryFn: async () => (await supabase.from("lesson_progress").select("video_position_seconds, audio_position_seconds").eq("lesson_id", lessonId).eq("user_id", userId).maybeSingle()).data,
  });
  function savePosition(field: "video_position_seconds" | "audio_position_seconds", sec: number) {
    if (!lesson || !data?.hasAccess || preview) return;
    void supabase.from("lesson_progress").upsert(
      { org_id: org.id, course_id: lesson.course_id, lesson_id: lesson.id, user_id: userId, ...(field === "video_position_seconds" ? { video_position_seconds: sec } : { audio_position_seconds: sec }) },
      { onConflict: "lesson_id,user_id" },
    );
  }
  const lastVideoSave = useRef(0);
  const videoSeeded = useRef(false);
  const audioResPaths = (resources ?? []).map((r) => r.file_path).filter(isAudioPath) as string[];
  const { data: audioResUrls } = useQuery({
    queryKey: ["lesson-audio-res", audioResPaths.join()],
    enabled: audioResPaths.length > 0,
    queryFn: () => signPaths(audioResPaths),
  });

  // Record "last viewed" for Continue Learning.
  useEffect(() => {
    if (!lesson || !data?.hasAccess || preview) return;
    supabase
      .from("lesson_progress")
      .upsert(
        { org_id: org.id, course_id: lesson.course_id, lesson_id: lesson.id, user_id: userId, last_viewed_at: new Date().toISOString() },
        { onConflict: "lesson_id,user_id" },
      )
      .then(() => qc.invalidateQueries({ queryKey: ["library"] }));
  }, [lesson?.id, data?.hasAccess]); // eslint-disable-line react-hooks/exhaustive-deps

  async function completeAndContinue() {
    if (!lesson) return;
    if (preview) { toast.info("Preview only, progress isn't recorded."); return; }
    if (data?.hasAccess) {
      setSaving(true);
      const { error } = await supabase.from("lesson_progress").upsert(
        {
          org_id: org.id,
          course_id: lesson.course_id,
          lesson_id: lesson.id,
          user_id: userId,
          completed_at: new Date().toISOString(),
          last_viewed_at: new Date().toISOString(),
        },
        { onConflict: "lesson_id,user_id" },
      );
      setSaving(false);
      if (error) { toast.error(error.message); return; }
      await qc.invalidateQueries({ queryKey: ["course"] });
      qc.invalidateQueries({ queryKey: ["library"] });
    }
    if (next) navigate({ to: "/masterclass/$courseSlug/l/$lessonId", params: { courseSlug, lessonId: next.id } });
    else {
      toast.success("MasterClass complete!");
      navigate({ to: "/masterclass/$courseSlug", params: { courseSlug } });
    }
  }

  async function openResource(r: { file_path: string | null; external_url: string | null }) {
    const url = r.file_path ? await signedFileUrl(r.file_path) : r.external_url;
    if (url) window.open(url, "_blank", "noopener");
  }

  if (isLoading) return <div className="p-10 text-muted-foreground">Loading…</div>;
  if (!data || (!data.hasAccess && !isAdmin))
    return (
      <div className="p-10">
        This lesson isn't available.{" "}
        <Link to="/masterclass" className="text-primary underline">Back to MasterClass</Link>
      </div>
    );
  if (!lesson) return <div className="p-10">Lesson not found.</div>;

  return (
    <div className="mx-auto grid max-w-7xl gap-0 lg:grid-cols-[300px_1fr]">
      <aside className="border-b bg-sidebar lg:min-h-[calc(100vh-4rem)] lg:border-b-0 lg:border-r">
        <div className="p-5">
          <Link to="/masterclass/$courseSlug" params={{ courseSlug }} className="font-display text-lg font-semibold hover:underline">
            {data.course.title.replace(/Masterclass/g, "MasterClass")}
          </Link>
          <div className="mt-3 flex justify-between text-xs text-muted-foreground">
            <span>{data.progress.percent}% complete</span>
            <span>{data.progress.completed}/{data.progress.total}</span>
          </div>
          <Progress value={data.progress.percent} className="mt-1 h-1.5" />
        </div>
        <nav className="pb-6">
          {data.modules.map((m) => (
            <div key={m.id} className="mt-2">
              <p className="px-5 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{m.title}</p>
              {m.lessons.map((l) => {
                const active = l.id === lessonId;
                return (
                  <Link
                    key={l.id}
                    to="/masterclass/$courseSlug/l/$lessonId"
                    params={{ courseSlug, lessonId: l.id }}
                    className={`flex items-center gap-2.5 px-5 py-2 text-sm ${active ? "bg-accent font-semibold" : "hover:bg-accent/60"}`}
                  >
                    {data.progress.done.has(l.id) ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                    ) : active ? (
                      <PlayCircle className="h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{l.title}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="min-w-0 px-4 py-8 sm:px-6 lg:px-12">
        {preview && (
          <div role="status" className="mb-6 rounded-lg border border-primary/40 bg-accent px-4 py-2 text-sm">
            Preview: {draft ? "showing unsaved changes" : "showing the saved lesson"}
            {lesson.status !== "published" && " · this lesson is a draft and members can't see it yet"}.
          </div>
        )}
        <h1 className="text-3xl font-semibold">{lesson.title}</h1>

        {lesson.video_type !== "none" && videoSrc && (
          <div className="mt-6 aspect-video overflow-hidden rounded-xl bg-foreground">
            {lesson.video_type === "upload" ? (
              <video
                src={videoSrc} controls preload="metadata" playsInline className="h-full w-full"
                onLoadedMetadata={(e) => {
                  const start = Number(myProgress?.video_position_seconds ?? 0);
                  if (!videoSeeded.current && start > 0 && start < e.currentTarget.duration - 3) e.currentTarget.currentTime = start;
                  videoSeeded.current = true;
                }}
                onTimeUpdate={(e) => { const c = e.currentTarget.currentTime; if (Math.abs(c - lastVideoSave.current) >= 10) { lastVideoSave.current = c; savePosition("video_position_seconds", Math.floor(c)); } }}
                onPause={(e) => savePosition("video_position_seconds", Math.floor(e.currentTarget.currentTime))}
                onEnded={() => savePosition("video_position_seconds", 0)}
              />
            ) : (
              <iframe src={videoSrc} className="h-full w-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen title={lesson.title} />
            )}
          </div>
        )}

        {lesson.audio_path && audioSrc && (
          <div className="mt-6 max-w-3xl">
            <AudioPlayer key={audioSrc} src={audioSrc} title={`Listen: ${lesson.title}`} start={Number(myProgress?.audio_position_seconds ?? 0)} onPosition={(s) => savePosition("audio_position_seconds", s)} />
          </div>
        )}

        {html && (
          // Sanitized against a strict allowlist in lessonHtml().
          <div className="lesson-prose mt-8 max-w-3xl break-words" dangerouslySetInnerHTML={{ __html: html }} />
        )}

        {resources && resources.length > 0 && (
          <section className="mt-10 max-w-3xl">
            <h2 className="text-lg font-semibold">Resources</h2>
            <ul className="mt-3 divide-y rounded-xl border bg-card">
              {resources.map((r) => (
                <li key={r.id}>
                  {isAudioPath(r.file_path) && audioResUrls?.[r.file_path!] ? (
                    <div className="px-4 py-3 text-sm">
                      <p className="mb-2 font-medium">{r.name}</p>
                      <AudioPlayer mini src={audioResUrls[r.file_path!]!} title={r.name} />
                    </div>
                  ) : <button onClick={() => openResource(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-accent">
                    {r.external_url ? <ExternalLink className="h-4 w-4 text-muted-foreground" /> : <Download className="h-4 w-4 text-muted-foreground" />} {r.name}
                  </button>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-12 flex max-w-3xl flex-wrap items-center justify-between gap-3 border-t pt-6">
          {prev ? (
            <Button variant="ghost" asChild>
              <Link to="/masterclass/$courseSlug/l/$lessonId" params={{ courseSlug, lessonId: prev.id }}>
                <ChevronLeft className="h-4 w-4" /> Previous
              </Link>
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            {next && (
              <Button variant="outline" asChild>
                <Link to="/masterclass/$courseSlug/l/$lessonId" params={{ courseSlug, lessonId: next.id }}>
                  Next <ChevronRight className="h-4 w-4" />
                </Link>
              </Button>
            )}
            <Button onClick={completeAndContinue} disabled={saving}>
              {next ? "Complete & continue" : "Complete MasterClass"}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
