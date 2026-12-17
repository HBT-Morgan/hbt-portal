import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { slugify, useOrg, type Course, type Lesson } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LessonEditor } from "@/components/portal/LessonEditor";
import { useLessonUploads } from "@/lib/uploads/tray";

export const Route = createFileRoute("/_authenticated/_portal/admin/courses/$courseId")({
  head: () => ({ meta: [{ title: "Edit course | Admin" }] }),
  component: CourseEditor,
});

type Tbl = "modules" | "lessons";

function CourseEditor() {
  const { courseId } = Route.useParams();
  const { org } = useOrg();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const key = ["admin-course", courseId];

  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [c, m, l] = await Promise.all([
        supabase.from("courses").select("*").eq("id", courseId).single(),
        supabase.from("modules").select("*").eq("course_id", courseId).order("position"),
        supabase.from("lessons").select("*").eq("course_id", courseId).order("position"),
      ]);
      return { course: c.data, modules: m.data ?? [], lessons: l.data ?? [] };
    },
  });

  const [form, setForm] = useState<Partial<Course>>({});
  const [editing, setEditing] = useState<Lesson | null>(null);
  useEffect(() => {
    if (data?.course) setForm(data.course);
  }, [data?.course]);

  const refresh = () => qc.invalidateQueries({ queryKey: key });

  async function saveCourse() {
    const { error } = await supabase
      .from("courses")
      .update({
        title: form.title ?? data?.course?.title ?? "Untitled",
        description: form.description ?? null,
        slug: slugify(form.slug || form.title || ""),
        status: form.status ?? "draft",
        show_when_locked: !!form.show_when_locked,
        purchase_url: form.purchase_url || null,
        price_text: form.price_text || null,
        thumbnail_url: form.thumbnail_url || null,
      })
      .eq("id", courseId);
    if (error) { toast.error(error.message); return; }
    toast.success("Course saved");
    refresh();
  }

  async function uploadThumb(file: File) {
    const path = `${org.id}/courses/${courseId}-${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { upsert: true });
    if (error) { toast.error(error.message); return; }
    const url = supabase.storage.from("branding").getPublicUrl(path).data.publicUrl;
    setForm((f) => ({ ...f, thumbnail_url: url }));
  }

  async function deleteCourse() {
    if (!confirm("Delete this course and all its lessons?")) return;
    await supabase.from("courses").delete().eq("id", courseId);
    navigate({ to: "/admin/courses", });
  }

  async function addModule() {
    const title = prompt("Module title");
    if (!title) return;
    await supabase.from("modules").insert({ org_id: org.id, course_id: courseId, title, position: data?.modules.length ?? 0 });
    refresh();
  }

  async function renameModule(id: string, current: string) {
    const title = prompt("Rename module", current);
    if (!title) return;
    await supabase.from("modules").update({ title }).eq("id", id);
    refresh();
  }

  async function remove(tbl: Tbl, id: string) {
    if (!confirm("Delete? This can't be undone.")) return;
    await supabase.from(tbl).delete().eq("id", id);
    refresh();
  }

  async function move(tbl: Tbl, list: { id: string; position: number }[], i: number, dir: -1 | 1) {
    const a = list[i];
    const b = list[i + dir];
    if (!a || !b) return;
    // Normalize positions to indexes, then swap.
    await Promise.all(
      list.map((item, idx) => {
        const pos = idx === i ? i + dir : idx === i + dir ? i : idx;
        return supabase.from(tbl).update({ position: pos }).eq("id", item.id);
      }),
    );
    refresh();
  }

  async function addLesson(moduleId: string) {
    const title = prompt("Lesson title");
    if (!title) return;
    const count = data?.lessons.filter((l) => l.module_id === moduleId).length ?? 0;
    const { data: l } = await supabase
      .from("lessons")
      .insert({ org_id: org.id, course_id: courseId, module_id: moduleId, title, position: count })
      .select("*")
      .single();
    refresh();
    if (l) setEditing(l);
  }

  if (!data?.course) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div>
      <Link to="/admin/courses" className="text-sm text-muted-foreground hover:text-foreground">← Courses</Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">{data.course.title}</h1>
        <Button variant="outline" asChild>
          <a href={`/masterclass/${data.course.slug}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" /> Preview as member
          </a>
        </Button>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Click a lesson to edit it. Written content supports headings, bold, lists, quotes and links (select text, then press the link button).
        Paste Loom, YouTube or Vimeo share links as-is. Each lesson can have as many files and links as you need, drag to reorder.
        Use Preview to see unsaved changes exactly as members will; only published lessons are ever shown to members.
      </p>

      <section className="mt-6 space-y-4 rounded-xl border bg-card p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><Label>Title</Label><Input value={form.title ?? ""} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="space-y-2">
            <Label>Slug (course identifier for GHL)</Label>
            <Input value={form.slug ?? ""} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
          </div>
        </div>
        <div className="space-y-2"><Label>Description</Label><Textarea rows={3} value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        <div className="space-y-2">
          <Label>Thumbnail</Label>
          <div className="flex items-center gap-4">
            {form.thumbnail_url && <img src={form.thumbnail_url} alt="" className="h-16 w-28 rounded object-cover" />}
            <Input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadThumb(e.target.files[0])} />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><Label>Purchase URL (GHL checkout / sales page)</Label><Input placeholder="https://" value={form.purchase_url ?? ""} onChange={(e) => setForm({ ...form, purchase_url: e.target.value })} /></div>
          <div className="space-y-2"><Label>Price text (optional)</Label><Input placeholder="$197" value={form.price_text ?? ""} onChange={(e) => setForm({ ...form, price_text: e.target.value })} /></div>
        </div>
        <div className="flex flex-wrap gap-8">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.status === "published"} onCheckedChange={(v) => setForm({ ...form, status: v ? "published" : "draft" })} /> Published
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={!!form.show_when_locked} onCheckedChange={(v) => setForm({ ...form, show_when_locked: v })} /> Show locked course to unenrolled members
          </label>
        </div>
        <div className="flex justify-between">
          <Button onClick={saveCourse}>Save course</Button>
          <Button variant="ghost" className="text-destructive" onClick={deleteCourse}>Delete course</Button>
        </div>
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Modules & lessons</h2>
          <Button variant="outline" onClick={addModule}><Plus className="h-4 w-4" /> Add module</Button>
        </div>
        <div className="mt-4 space-y-4">
          {data.modules.map((m, mi) => {
            const lessons = data.lessons.filter((l) => l.module_id === m.id);
            return (
              <div key={m.id} className="rounded-xl border bg-card">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <p className="font-semibold">{m.title}</p>
                  <div className="flex gap-1">
                    <IconBtn onClick={() => move("modules", data.modules, mi, -1)}><ArrowUp className="h-4 w-4" /></IconBtn>
                    <IconBtn onClick={() => move("modules", data.modules, mi, 1)}><ArrowDown className="h-4 w-4" /></IconBtn>
                    <IconBtn onClick={() => renameModule(m.id, m.title)}><Pencil className="h-4 w-4" /></IconBtn>
                    <IconBtn onClick={() => remove("modules", m.id)}><Trash2 className="h-4 w-4" /></IconBtn>
                  </div>
                </div>
                <ul>
                  {lessons.map((l, li) => (
                    <li key={l.id} className="flex items-center justify-between border-b px-4 py-2 text-sm last:border-0">
                      <button className="text-left hover:underline" onClick={() => setEditing(l)}>
                        {l.title}
                        {l.status === "draft" && <span className="ml-2 text-xs text-muted-foreground">(draft)</span>}
                        <LessonUploadBadge lessonId={l.id} />
                      </button>
                      <div className="flex gap-1">
                        <IconBtn onClick={() => move("lessons", lessons, li, -1)}><ArrowUp className="h-4 w-4" /></IconBtn>
                        <IconBtn onClick={() => move("lessons", lessons, li, 1)}><ArrowDown className="h-4 w-4" /></IconBtn>
                        <IconBtn onClick={() => setEditing(l)}><Pencil className="h-4 w-4" /></IconBtn>
                        <IconBtn onClick={() => remove("lessons", l.id)}><Trash2 className="h-4 w-4" /></IconBtn>
                      </div>
                    </li>
                  ))}
                </ul>
                <button onClick={() => addLesson(m.id)} className="flex w-full items-center gap-2 px-4 py-3 text-sm text-primary hover:bg-accent">
                  <Plus className="h-4 w-4" /> Add lesson
                </button>
              </div>
            );
          })}
          {data.modules.length === 0 && <p className="text-sm text-muted-foreground">Add your first module to start adding lessons.</p>}
        </div>
      </section>

      {editing && (
        <LessonEditor
          lesson={editing}
          courseSlug={data.course.slug}
          onClose={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function IconBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
      {children}
    </button>
  );
}

function LessonUploadBadge({ lessonId }: { lessonId: string }) {
  const jobs = useLessonUploads(lessonId).filter((j) => j.kind !== "image");
  const j = jobs[0];
  if (!j) return null;
  const what = j.kind === "video" ? "Video" : j.kind === "audio" ? "Audio" : j.kind === "thumbnail" ? "Thumbnail" : "File";
  return <span className={`ml-2 text-xs ${j.status === "error" ? "text-destructive" : "text-muted-foreground"}`} data-lesson-upload>{j.status === "error" ? `${what} upload failed` : j.status === "queued" ? `${what} waiting to upload…` : `${what} uploading… ${j.pct}%`}{jobs.length > 1 ? ` (+${jobs.length - 1})` : ""}</span>;
}
