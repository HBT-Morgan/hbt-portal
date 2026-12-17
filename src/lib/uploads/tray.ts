// Global admin upload tray: resumable uploads that outlive the lesson dialog and in-app navigation.
// Module-level store (browser only); at most MAX_ACTIVE uploads run at once, the rest wait in order.
import { useSyncExternalStore } from "react";
import { resumableUpload, type ResumableHandle } from "@/lib/resumable-upload";

export const MAX_ACTIVE = 3;
export type UploadKind = "video" | "audio" | "thumbnail" | "resource" | "image";
export type UploadStatus = "queued" | "uploading" | "paused" | "attaching" | "error" | "done";
export type UploadJob = {
  id: string; name: string; path: string; kind: UploadKind; lessonId: string | null;
  pct: number; status: UploadStatus; error?: string | undefined;
};
type Internal = UploadJob & { file: Blob; contentType: string; bucket?: string | undefined; attach?: (() => Promise<void>) | undefined; handle?: ResumableHandle | undefined; settle: (ok: boolean) => void };

/** Pure scheduler rule: which queued jobs may start now (FIFO, capped). Exported for tests. */
export function jobsToStart(jobs: Pick<UploadJob, "id" | "status">[], max = MAX_ACTIVE): string[] {
  const running = jobs.filter((j) => j.status === "uploading" || j.status === "paused").length;
  return jobs.filter((j) => j.status === "queued").slice(0, Math.max(0, max - running)).map((j) => j.id);
}

let jobs: Internal[] = [];
let snapshot: UploadJob[] = [];
const listeners = new Set<() => void>();
const emit = () => { snapshot = jobs.map(({ file: _f, attach: _a, handle: _h, settle: _s, contentType: _c, bucket: _b, ...pub }) => pub); listeners.forEach((l) => l()); };
const patch = (id: string, p: Partial<Internal>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j)); emit(); };
const get = (id: string) => jobs.find((j) => j.id === id);

function pump() {
  for (const id of jobsToStart(jobs)) start(id);
}

function start(id: string) {
  const j = get(id);
  if (!j) return;
  patch(id, { status: "uploading", error: undefined });
  const handle = resumableUpload({
    path: j.path, file: j.file, contentType: j.contentType, ...(j.bucket ? { bucket: j.bucket } : {}),
    onProgress: (f) => { const cur = get(id); if (cur && cur.status === "uploading") patch(id, { pct: Math.round(f * 100) }); },
    onError: (error) => { patch(id, { status: "error", error }); pump(); },
  });
  patch(id, { handle });
  handle.done.then(async () => {
    const cur = get(id);
    if (!cur) return;
    patch(id, { pct: 100, status: cur.attach ? "attaching" : "done" });
    try {
      await cur.attach?.();
      patch(id, { status: "done" });
      cur.settle(true);
      // Finished rows clear themselves after a short moment.
      setTimeout(() => { jobs = jobs.filter((x) => x.id !== id); emit(); }, 4000);
    } catch (e) {
      patch(id, { status: "error", error: `Uploaded, but couldn't attach it to the lesson: ${(e as Error).message}`, attach: cur.attach });
    }
    pump();
  }).catch(() => { /* cancelled */ });
}

export const uploadTray = {
  /** Adds an upload; resolves true once stored (and attached, if `attach` is given). */
  add(opts: { file: Blob; path: string; name: string; kind: UploadKind; lessonId?: string | null; contentType: string; bucket?: string; attach?: () => Promise<void> }): Promise<boolean> {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      jobs = [...jobs, { id, name: opts.name, path: opts.path, kind: opts.kind, lessonId: opts.lessonId ?? null, pct: 0, status: "queued", file: opts.file, contentType: opts.contentType, bucket: opts.bucket, attach: opts.attach, settle: resolve }];
      emit(); pump();
    });
  },
  pause(id: string) { const j = get(id); if (j?.handle && j.status === "uploading") { j.handle.pause(); patch(id, { status: "paused" }); } },
  resume(id: string) { const j = get(id); if (j?.handle && j.status === "paused") { patch(id, { status: "uploading" }); j.handle.resume(); } },
  retry(id: string) {
    const j = get(id);
    if (!j || j.status !== "error") return;
    if (j.pct === 100 && j.attach) { // stored, only attaching failed
      patch(id, { status: "attaching", error: undefined });
      j.attach().then(() => { patch(id, { status: "done" }); j.settle(true); }, (e: Error) => patch(id, { status: "error", error: `Uploaded, but couldn't attach it to the lesson: ${e.message}` }));
      return;
    }
    patch(id, { status: "queued", error: undefined }); pump();
  },
  cancel(id: string) { const j = get(id); j?.handle?.cancel(); jobs = jobs.filter((x) => x.id !== id); j?.settle(false); emit(); pump(); },
  dismiss(id: string) { jobs = jobs.filter((x) => x.id !== id); emit(); },
  active: () => jobs.some((j) => j.status !== "done" && j.status !== "error"),
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  snapshot: () => snapshot,
};

const empty: UploadJob[] = [];
export function useUploadJobs() {
  return useSyncExternalStore(uploadTray.subscribe, uploadTray.snapshot, () => empty);
}
/** Active (not finished) uploads for one lesson, newest last. */
export function useLessonUploads(lessonId: string) {
  return useUploadJobs().filter((j) => j.lessonId === lessonId && j.status !== "done");
}
