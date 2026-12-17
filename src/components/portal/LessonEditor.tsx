import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, GripVertical, ImageIcon, Link2, Music, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Lesson } from "@/lib/portal";
import { lessonHtml, linkResourceName, previewKey, safeHref, sanitizeLessonHtml, type LessonPreviewDraft } from "@/lib/lesson-content";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RichTextEditor, type UploadedImage } from "./RichTextEditor";
import { uploadTray, useLessonUploads, type UploadKind } from "@/lib/uploads/tray";
import { LessonThumb } from "./LessonThumb";
import { AUDIO_ACCEPT, contentTypeFor, isAudioPath, RESOURCE_ACCEPT, resizeImage, signLessonHtml, signPaths, thumbnailImage, uploadProblem, useLessonThumbs } from "@/lib/lesson-media";

const safe = (n: string) => n.replace(/[^\w.-]/g, "_");

export function LessonEditor({ lesson, courseSlug, onClose }: { lesson: Lesson; courseSlug: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(() => ({ ...lesson, content: lessonHtml(lesson.content) }));
  const [contentReady, setContentReady] = useState(false);
  const pending = useLessonUploads(lesson.id);
  const pendingOf = (kind: UploadKind) => pending.find((j) => j.kind === kind);
  // Keep the open form in step when a background upload attaches itself to this lesson.
  const attached = useRef<(kind: UploadKind, path: string) => void>(() => {});
  attached.current = (kind, path) => setForm((f) => kind === "video" ? { ...f, video_type: "upload", video_url: path } : kind === "audio" ? { ...f, audio_path: path } : kind === "thumbnail" ? { ...f, thumbnail_path: path } : f);
  // Stored images are private: swap their tokens for signed URLs before the editor opens.
  useEffect(() => {
    let live = true;
    signLessonHtml(lessonHtml(lesson.content)).then((html) => { if (live) { setForm((f) => ({ ...f, content: html })); setContentReady(true); } });
    return () => { live = false; };
  }, [lesson.content]);
  const thumbs = useLessonThumbs([form]);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkName, setLinkName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: resources } = useQuery({
    queryKey: ["admin-res", lesson.id],
    queryFn: async () => (await supabase.from("lesson_resources").select("*").eq("lesson_id", lesson.id).order("position")).data ?? [],
  });
  const refreshRes = () => qc.invalidateQueries({ queryKey: ["admin-res", lesson.id] });
  const base = `${lesson.org_id}/${lesson.course_id}/${lesson.id}`;
  // Read the current max from the database so quick successive adds never share a position.
  const nextPos = async () => {
    const { data } = await supabase.from("lesson_resources").select("position").eq("lesson_id", lesson.id).order("position", { ascending: false }).limit(1);
    return (data?.[0]?.position ?? -1) + 1;
  };

  const ctype = (file: Blob) => (file instanceof File ? contentTypeFor(file) : file.type || "application/octet-stream");
  /** Writes a finished upload straight onto the lesson row, so saving never waits for an upload. */
  const attachField = (kind: "video" | "audio" | "thumbnail", path: string) => async () => {
    const col = kind === "video" ? "video_url" : kind === "audio" ? "audio_path" : "thumbnail_path";
    const { data: cur } = await supabase.from("lessons").select("audio_path, thumbnail_path").eq("id", lesson.id).single();
    const { error } = await supabase.from("lessons").update(kind === "video" ? { video_type: "upload", video_url: path } : { [col]: path }).eq("id", lesson.id);
    if (error) throw new Error(error.message);
    const old = kind === "audio" ? cur?.audio_path : kind === "thumbnail" ? cur?.thumbnail_path : null;
    if (old && old !== path) await supabase.storage.from("lesson-files").remove([old]);
    attached.current(kind, path);
    qc.invalidateQueries({ queryKey: ["course"] });
  };
  function queueField(kind: "video" | "audio" | "thumbnail", file: Blob, path: string, name: string) {
    void uploadTray.add({ file, path, name, kind, lessonId: lesson.id, contentType: ctype(file), attach: attachField(kind, path) })
      .then((ok) => { if (ok) toast.success(`${name} is attached to “${form.title || "the lesson"}”`); });
  }

  function uploadVideo(file: File) {
    const bad = uploadProblem(file, "video");
    if (bad) { toast.error(bad); return; }
    queueField("video", file, `${base}/video-${Date.now()}-${safe(file.name)}`, file.name);
  }

  function uploadAudio(file: File) {
    const bad = uploadProblem(file, "audio");
    if (bad) { toast.error(bad); return; }
    setAudioName(file.name);
    queueField("audio", file, `${base}/audio-${Date.now()}-${safe(file.name)}`, file.name);
  }

  async function uploadThumb(file: File) {
    const bad = uploadProblem(file, "image");
    if (bad) { toast.error(bad); return; }
    try {
      const t = await thumbnailImage(file);
      queueField("thumbnail", t.blob, `${base}/thumb-${Date.now()}.${t.ext}`, "Thumbnail");
    } catch (e) { toast.error((e as Error).message); }
  }

  async function uploadImage(file: File): Promise<UploadedImage | null> {
    const bad = uploadProblem(file, "image");
    if (bad) { toast.error(bad); return null; }
    try {
      const r = await resizeImage(file, 1600);
      const path = `${base}/img-${Date.now()}.${r.ext}`;
      if (!(await uploadTray.add({ file: r.blob, path, name: file.name || "Image", kind: "image", lessonId: lesson.id, contentType: r.blob.type || "image/jpeg" }))) return null;
      const url = (await signPaths([path]))[path];
      if (!url) { toast.error("The image uploaded but couldn't be shown. Try again."); return null; }
      return { src: url, width: r.width, height: r.height };
    } catch (e) { toast.error((e as Error).message); return null; }
  }

  function addFiles(files: FileList) {
    for (const file of Array.from(files)) {
      const bad = uploadProblem(file, "resource");
      if (bad) { toast.error(bad); continue; }
      const path = `${base}/res-${Date.now()}-${safe(file.name)}`;
      void uploadTray.add({ file, path, name: file.name, kind: "resource", lessonId: lesson.id, contentType: ctype(file), attach: async () => {
        const pos = await nextPos();
        const { error } = await supabase.from("lesson_resources").insert({ org_id: lesson.org_id, course_id: lesson.course_id, lesson_id: lesson.id, name: file.name.replace(/\.[^.]+$/, ""), file_path: path, position: pos });
        if (error) throw new Error(error.message);
        refreshRes();
      } });
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  async function addLink() {
    const url = safeHref(linkUrl);
    if (!url) { toast.error("Enter a full link, e.g. https://example.com"); return; }
    const { error } = await supabase.from("lesson_resources").insert({
      org_id: lesson.org_id, course_id: lesson.course_id, lesson_id: lesson.id,
      name: linkResourceName(linkName, url), external_url: url, position: await nextPos(),
    });
    if (error) { toast.error(error.message); return; }
    setLinkName(""); setLinkUrl(""); setLinkOpen(false);
    refreshRes();
  }

  async function renameRes(id: string, name: string, fallback: string) {
    const v = name.trim() || fallback;
    await supabase.from("lesson_resources").update({ name: v }).eq("id", id);
    refreshRes();
  }

  async function removeRes(id: string, path: string | null) {
    if (path) await supabase.storage.from("lesson-files").remove([path]);
    await supabase.from("lesson_resources").delete().eq("id", id);
    refreshRes();
  }

  async function dropOn(targetId: string) {
    if (!resources || !dragId || dragId === targetId) return;
    const list = [...resources];
    const from = list.findIndex((r) => r.id === dragId);
    const to = list.findIndex((r) => r.id === targetId);
    const [moved] = list.splice(from, 1);
    if (!moved) return;
    list.splice(to, 0, moved);
    qc.setQueryData(["admin-res", lesson.id], list.map((r, i) => ({ ...r, position: i })));
    await Promise.all(list.map((r, i) => supabase.from("lesson_resources").update({ position: i }).eq("id", r.id)));
    setDragId(null);
    refreshRes();
  }

  function preview() {
    const draft: LessonPreviewDraft = {
      title: form.title, content: sanitizeLessonHtml(form.content ?? ""),
      video_type: form.video_type, video_url: form.video_url,
      audio_path: form.audio_path, thumbnail_path: form.thumbnail_path,
    };
    localStorage.setItem(previewKey(lesson.id), JSON.stringify(draft));
    window.open(`/masterclass/${courseSlug}/l/${lesson.id}?preview=1`, "_blank", "noopener");
  }

  async function save() {
    const content = sanitizeLessonHtml(form.content ?? "");
    // Fields with an upload still running are left alone; the upload attaches itself when it finishes.
    const row: { title: string; content: string | null; status: typeof form.status; video_type?: typeof form.video_type; video_url?: string | null; audio_path?: string | null; thumbnail_path?: string | null } = { title: form.title, content: content || null, status: form.status };
    if (!pendingOf("video")) Object.assign(row, { video_type: form.video_type, video_url: form.video_url });
    if (!pendingOf("audio")) row.audio_path = form.audio_path;
    if (!pendingOf("thumbnail")) row.thumbnail_path = form.thumbnail_path;
    const { error } = await supabase.from("lessons").update(row).eq("id", lesson.id);
    if (error) { toast.error(error.message); return; }
    // Replaced audio/thumbnail files are no longer referenced anywhere.
    const stale = ([[lesson.audio_path, form.audio_path, "audio"], [lesson.thumbnail_path, form.thumbnail_path, "thumbnail"]] as const)
      .filter(([was, now, kind]) => was && was !== now && !pendingOf(kind)).map(([was]) => was) as string[];
    if (stale.length) await supabase.storage.from("lesson-files").remove(stale);
    qc.invalidateQueries({ queryKey: ["course"] });
    localStorage.removeItem(previewKey(lesson.id));
    toast.success(pending.some((j) => j.kind !== "image") ? "Lesson saved. Uploads keep going in the tray and attach automatically." : "Lesson saved");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Edit lesson</DialogTitle></DialogHeader>
        <div className="space-y-5">
          <div className="space-y-2"><Label htmlFor="lesson-title">Title</Label><Input id="lesson-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>

          <div className="space-y-2">
            <Label>Video</Label>
            <div className="flex flex-wrap gap-2">
              {(["none", "embed", "upload"] as const).map((t) => (
                <Button key={t} type="button" size="sm" variant={form.video_type === t ? "default" : "outline"} onClick={() => setForm({ ...form, video_type: t, video_url: t === lesson.video_type ? lesson.video_url : null })}>
                  {t === "none" ? "No video" : t === "embed" ? "Video link / embed" : "Upload video"}
                </Button>
              ))}
            </div>
            {form.video_type === "embed" && (
              <>
                <Input aria-label="Video link" placeholder="https://www.loom.com/share/…  ·  YouTube  ·  Vimeo" value={form.video_url ?? ""} onChange={(e) => setForm({ ...form, video_url: e.target.value })} />
                <p className="text-xs text-muted-foreground">Paste the normal share link from Loom, YouTube or Vimeo, we convert it to the player automatically.</p>
              </>
            )}
            <p className="text-xs text-muted-foreground">Large videos stream better from Vimeo or YouTube (unlisted). Paste the share link under Video link / embed.</p>
            {form.video_type === "upload" && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Videos up to 2 GB; for best playback we recommend Vimeo.</p>
                <Input type="file" accept="video/*" aria-label="Upload video file" onChange={(e) => e.target.files?.[0] && uploadVideo(e.target.files[0])} />
                {pendingOf("video") ? <UploadingLine job={pendingOf("video")!} label="Video" /> : form.video_url && <p className="text-xs text-muted-foreground">Current: {form.video_url.split("/").pop()}</p>}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>Audio</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="file" accept={AUDIO_ACCEPT} aria-label="Upload audio file" className="max-w-xs" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadAudio(f); }} />
              {pendingOf("audio") && <UploadingLine job={pendingOf("audio")!} label="Audio" />}
              {!pendingOf("audio") && form.audio_path && (
                <>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Music className="h-3.5 w-3.5" /> {audioName ?? form.audio_path.split("/").pop()}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, audio_path: null })}>Remove audio</Button>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">MP3, M4A or WAV, up to 200 MB. Members get a player that remembers where they stopped.</p>
          </div>

          <div className="space-y-2">
            <Label>Thumbnail</Label>
            <div className="flex flex-wrap items-center gap-3">
              <LessonThumb url={thumbs[form.id]} number={form.position + 1} title={form.title} className="w-40" />
              <div className="space-y-2">
                <Input type="file" accept="image/*" aria-label="Upload thumbnail" className="max-w-xs" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadThumb(f); }} />
                {pendingOf("thumbnail") && <UploadingLine job={pendingOf("thumbnail")!} label="Thumbnail" />}
                {form.thumbnail_path && <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, thumbnail_path: null })}>Remove thumbnail</Button>}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Cropped to 16:9 and resized to 800x450. If left blank, YouTube, Vimeo and Loom videos use their own thumbnail, otherwise a navy tile with the lesson number.</p>
          </div>

          {pending.length > 0 && <p className="text-xs text-muted-foreground">Uploads continue in the tray at the bottom right. You can save, close this lesson or edit others; files attach to this lesson when they finish.</p>}

          <div className="space-y-2">
            <Label>Written content</Label>
            {contentReady
              ? <RichTextEditor value={form.content ?? ""} onChange={(html) => setForm((f) => ({ ...f, content: html }))} onImage={uploadImage} />
              : <div className="min-h-[180px] rounded-md border bg-card px-3 py-2 text-sm text-muted-foreground">Loading…</div>}
            <p className="text-xs text-muted-foreground">To add a link, select some text and press the link button. Pasting from Word or Google Docs keeps bold, lists and links. Add images with the image button or by pasting or dragging them in; they're resized to 1600px wide and location data is removed.</p>
          </div>

          <div className="space-y-2">
            <Label>Resources</Label>
            <p className="text-xs text-muted-foreground">Add as many files or links as you need. Drag to reorder. Files up to 2 GB: PDF, Word, Excel, PowerPoint, ZIP, audio, video or images. Audio files get a small player.</p>
            <ul className="divide-y rounded-md border" aria-label="Lesson resources">
              {resources?.map((r) => (
                <li
                  key={r.id} draggable
                  onDragStart={() => setDragId(r.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => dropOn(r.id)}
                  className={`flex items-center gap-2 px-2 py-2 text-sm ${dragId === r.id ? "opacity-50" : ""}`}
                >
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />
                  <Input
                    aria-label="Resource name" defaultValue={r.name} className="h-8"
                    onBlur={(e) => e.target.value !== r.name && renameRes(r.id, e.target.value, r.external_url ? linkResourceName("", r.external_url) : r.name)}
                  />
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                    {r.external_url ? <><Link2 className="h-3 w-3" /> Link</> : isAudioPath(r.file_path) ? <><Music className="h-3 w-3" /> Audio</> : /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(r.file_path ?? "") ? <><ImageIcon className="h-3 w-3" /> Image</> : <><FileText className="h-3 w-3" /> File</>}
                  </span>
                  <button type="button" aria-label={`Remove ${r.name}`} onClick={() => removeRes(r.id, r.file_path)} className="shrink-0 p-1 text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
              {pending.filter((j) => j.kind === "resource").map((j) => <li key={j.id} className="px-3 py-2"><UploadingLine job={j} label={j.name} /></li>)}
              {resources?.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No resources yet.</li>}
            </ul>
            <input ref={fileRef} type="file" multiple hidden accept={RESOURCE_ACCEPT} aria-label="Choose files" onChange={(e) => e.target.files?.length && addFiles(e.target.files)} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Add a file</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setLinkOpen((v) => !v)}><Plus className="h-4 w-4" /> Add a link</Button>
            </div>
            {linkOpen && (
              <div className="grid gap-2 rounded-md border bg-muted/40 p-3 sm:grid-cols-[1fr_1fr_auto]">
                <Input aria-label="Link URL" placeholder="https://" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
                <Input aria-label="Link name" placeholder="Name (defaults to the website)" value={linkName} onChange={(e) => setLinkName(e.target.value)} />
                <Button type="button" size="sm" onClick={addLink}>Add</Button>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <Switch checked={form.status === "published"} onCheckedChange={(v) => setForm({ ...form, status: v ? "published" : "draft" })} /> Published
          </label>

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="outline" onClick={preview}><ExternalLink className="h-4 w-4" /> Preview</Button>
            <Button onClick={save}>Save lesson</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Video uploading… 42%" status for a background upload tied to this lesson. */
export function UploadingLine({ job, label }: { job: { status: string; pct: number; error?: string | undefined }; label: string }) {
  const text = job.status === "error" ? `${label} upload failed. Retry it in the tray.` : job.status === "queued" ? `${label} waiting to upload…` : job.status === "paused" ? `${label} paused at ${job.pct}%` : job.status === "attaching" ? `${label} attaching…` : `${label} uploading… ${job.pct}%`;
  return <p className={`text-xs ${job.status === "error" ? "text-destructive" : "text-muted-foreground"}`} data-lesson-upload>{text}</p>;
}
