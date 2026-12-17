import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Pause, Play, RotateCw, X } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { uploadTray, useUploadJobs } from "@/lib/uploads/tray";

const label = { queued: "Waiting", uploading: "Uploading", paused: "Paused", attaching: "Attaching to lesson", error: "Failed", done: "Done" } as const;

/** Bottom-right tray for admin uploads; keeps running while admins save, close dialogs or move around admin. */
export function UploadTray() {
  const jobs = useUploadJobs();
  const [open, setOpen] = useState(true);
  const active = jobs.some((j) => j.status !== "done" && j.status !== "error");
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
  if (!jobs.length) return null;
  const running = jobs.filter((j) => j.status === "uploading" || j.status === "queued" || j.status === "paused" || j.status === "attaching").length;
  return (
    <section aria-label="Uploads" className="fixed bottom-20 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border bg-card shadow-lg md:bottom-4" data-upload-tray>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 border-b px-4 py-2.5 text-sm font-semibold">
        <span>{running ? `Uploading ${running} file${running === 1 ? "" : "s"}` : "Uploads"}</span>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
      </button>
      {open && (
        <ul className="max-h-72 space-y-2 overflow-y-auto p-3">
          {jobs.map((j) => (
            <li key={j.id} className="rounded-md border bg-muted/40 p-2 text-xs" data-upload-item>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium" title={j.name}>{j.name}</span>
                <span className="tabular-nums text-muted-foreground" data-upload-pct>{j.status === "queued" ? label.queued : `${j.pct}%`}</span>
                {j.status === "uploading" && <button type="button" aria-label={`Pause ${j.name}`} onClick={() => uploadTray.pause(j.id)} className="rounded p-1 hover:bg-accent"><Pause className="h-3.5 w-3.5" /></button>}
                {j.status === "paused" && <button type="button" aria-label={`Resume ${j.name}`} onClick={() => uploadTray.resume(j.id)} className="rounded p-1 hover:bg-accent"><Play className="h-3.5 w-3.5" /></button>}
                {j.status === "error" && <button type="button" aria-label={`Retry ${j.name}`} onClick={() => uploadTray.retry(j.id)} className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-primary hover:bg-accent"><RotateCw className="h-3.5 w-3.5" /> Retry</button>}
                {j.status !== "done" && j.status !== "attaching" && <button type="button" aria-label={`Cancel ${j.name}`} onClick={() => uploadTray.cancel(j.id)} className="rounded p-1 hover:bg-accent"><X className="h-3.5 w-3.5" /></button>}
              </div>
              <Progress value={j.pct} className="mt-1.5 h-1.5" />
              <p className={`mt-1 ${j.status === "error" ? "text-destructive" : "text-muted-foreground"}`} role={j.status === "error" ? "alert" : undefined}>{j.error ?? label[j.status]}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
