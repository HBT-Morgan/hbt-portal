import { useEffect, useRef, useState } from "react";
import { FileUp, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { checkMendDuplicates, processMendFile, queueMendFile, runMendOcr } from "@/lib/mend/mend.functions";
import { resumableUpload } from "@/lib/resumable-upload";
import { TierPicker, type TierValue } from "@/components/admin/GuideTiers";

import { GUIDE_UPLOAD_EXTENSIONS, fileExtension, unsupportedReason } from "@/lib/mend/processing";
const TYPES = GUIDE_UPLOAD_EXTENSIONS;
const MAX_FILES = 100, MAX_TOTAL = 2 * 1024 ** 3, MAX_FILE = 200 * 1024 ** 2, PARALLEL = 3;
type State = "waiting" | "uploading" | "extracting" | "indexed" | "needs_text" | "failed" | "duplicate";
type Item = { key: string; name: string; file?: File | undefined; state: State; progress: number; note?: string | undefined; sourceId?: string | undefined; hash?: string | undefined };
const LABEL: Record<State, string> = { waiting: "Waiting", uploading: "Uploading", extracting: "Processing", indexed: "Indexed", needs_text: "Needs text (scanned PDF)", failed: "Failed", duplicate: "Skipped, duplicate" };

async function sha256(file: File) {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function GuideBulkImport({ orgId, programs, pending, onChange }: { orgId: string; programs: { id: string; name: string }[]; pending: { id: string; title: string }[]; onChange: () => void }) {
  const [tier, setTier] = useState<TierValue>({ accessTier: "members", productIdentifiers: [] });
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const tierRef = useRef(tier); tierRef.current = tier;
  const resumed = useRef(false);
  const patch = (key: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));

  async function extract(item: Item, id: string, retry = false) {
    patch(item.key, { state: "extracting", sourceId: id, note: undefined });
    try {
      for (let batch = 0; batch < 1000; batch++) {
        const r = await processMendFile({ data: { id, retry: retry && batch === 0 } });
        if ("note" in r && r.note) patch(item.key, { note: r.note });
        if (r.status === "indexed") { patch(item.key, { state: "indexed", note: `${r.chunks ?? 0} chunks` }); return; }
        if (r.status === "needs_text") {
          patch(item.key, { state: "needs_text", note: "File kept. No selectable text found." });
          if (/\.pdf$/i.test(item.name)) await ocr(item, id);
          return;
        }
        if (r.status === "failed") { patch(item.key, { state: "failed", note: r.error ?? "Processing stopped. Retry from the saved checkpoint." }); return; }
        await new Promise((res) => setTimeout(res, "busy" in r && r.busy ? 5000 : 300));
      }
      patch(item.key, { note: "Processing continues in the background. Progress is saved." });
    } catch (e) { patch(item.key, { state: "failed", note: e instanceof Error ? e.message : "Processing failed" }); }
  }

  /** Scanned PDF: read it with OCR a few pages at a time. */
  async function ocr(item: Item, id: string) {
    patch(item.key, { state: "extracting", note: "Scanned PDF, starting OCR" });
    try {
      for (let i = 0; i < 500; i++) {
        const r: any = await runMendOcr({ data: { id } });
        if (r.total) patch(item.key, { note: `OCR page ${r.page} of ${r.total}` });
        if (r.done) { patch(item.key, { state: r.status === "indexed" ? "indexed" : "needs_text", note: r.status === "indexed" ? `Indexed (OCR), ${r.chunks ?? 0} chunks` : "OCR found no readable text" }); return; }
        if (r.busy) await new Promise((res) => setTimeout(res, 5000));
      }
    } catch (e) { patch(item.key, { state: "needs_text", note: e instanceof Error ? e.message : "OCR failed" }); }
  }

  async function runOne(item: Item, retry = false) {
    if (!item.file) return item.sourceId ? extract(item, item.sourceId, retry) : undefined;
    try {
      const file = item.file;
      const hash = item.hash ?? (await sha256(file));
      const ext = fileExtension(file.name);
      if (!item.sourceId) {
        patch(item.key, { state: "uploading", progress: 0, hash, note: undefined });
        const path = `${orgId}/bulk/${crypto.randomUUID()}.${ext}`;
        const h = resumableUpload({ path, file, bucket: "knowledge-files", contentType: file.type || "application/octet-stream", onProgress: (f) => patch(item.key, { progress: Math.round(f * 100) }), onError: (m) => patch(item.key, { note: m }) });
        await h.done;
        const q = await queueMendFile({ data: { path, filename: file.name, mime: file.type || "application/octet-stream", size: file.size, hash, ...tierRef.current } });
        if (q.duplicate) { patch(item.key, { state: "duplicate", note: `Duplicate of: ${q.title}` }); return; }
        item = { ...item, sourceId: q.id };
      }
      if (item.sourceId) await extract(item, item.sourceId, retry);
    } catch (e) { patch(item.key, { state: "failed", note: e instanceof Error ? e.message : "Upload failed" }); }
  }

  async function runQueue(list: Item[]) {
    let next = 0;
    await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < list.length) { const item = list[next++]; if (item) await runOne(item); } }));
    onChange();
  }

  async function addFiles(files: File[]) {
    setError("");
    const ok = files.filter((f) => TYPES.includes(fileExtension(f.name)));
    const skipped: Item[] = files.filter((f) => unsupportedReason(f.name)).map((f) => ({ key: crypto.randomUUID(), name: f.name, state: "failed", progress: 0, note: unsupportedReason(f.name) ?? "Unsupported file type" }));
    setItems((cur) => [...skipped, ...cur]);
    if (ok.length > MAX_FILES) return setError(`Choose up to ${MAX_FILES} files at a time.`);
    if (ok.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) return setError("A batch can be up to 2 GB in total.");
    const fresh: Item[] = ok.map((f) => ({ key: crypto.randomUUID(), name: f.name, file: f, state: f.size > MAX_FILE ? "failed" : "waiting", progress: 0, note: f.size > MAX_FILE ? "Larger than 200 MB" : undefined }));
    setItems((cur) => [...fresh, ...cur]);
    const hashed = await Promise.all(fresh.filter((i) => i.state === "waiting").map(async (i) => ({ ...i, hash: i.file ? await sha256(i.file) : "" })));
    const { existing } = await checkMendDuplicates({ data: { hashes: hashed.map((i) => i.hash ?? "") } });
    const seen = new Set<string>(); const todo: Item[] = [];
    for (const i of hashed) {
      const dup = existing.find((e) => e.hash === i.hash);
      if (dup || seen.has(i.hash ?? "")) patch(i.key, { state: "duplicate", note: dup ? `Duplicate of: ${dup.title}` : `Duplicate of: ${todo.find((x) => x.hash === i.hash)?.name ?? i.name} (this batch)` });
      else { seen.add(i.hash ?? ""); todo.push(i); }
    }
    await runQueue(todo);
  }

  // Resume: files already uploaded but not yet processed (tab closed mid-batch) carry on.
  useEffect(() => {
    if (resumed.current || !pending.length) return;
    resumed.current = true;
    const list = pending.map((p) => ({ key: p.id, name: p.title, state: "waiting" as State, progress: 100, sourceId: p.id }));
    setItems((cur) => [...list, ...cur]);
    void runQueue(list);
  }, [pending]);

  return <div className="mt-5 rounded-lg border bg-card p-4">
    <h3 className="font-display text-xl">Bulk import</h3>
    <p className="mt-1 text-sm text-muted-foreground">Select or drop up to 100 files (2 GB per batch, 200 MB per file): PDF, DOCX, TXT, MD, SRT, VTT, MP3, M4A, WAV, MP4, MOV. Titles default to the file name. Identical files are skipped. If you close this tab, uploaded files continue in the background. Audio and video originals are private and closed to members by default.</p>
    <div className="mt-3"><TierPicker idPrefix="bulk" value={tier} onChange={setTier} programs={programs} /><p className="mt-1 text-xs text-muted-foreground">Applies to the whole batch; you can change each file afterwards.</p></div>
    <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles([...e.dataTransfer.files]); }} className={`mt-3 flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center text-sm ${drag ? "border-primary bg-accent" : "border-border"}`}>
      <FileUp className="h-6 w-6 text-primary" /><span>Drop files here or <span className="text-primary underline">choose files</span></span>
      <input aria-label="Bulk import files" className="sr-only" type="file" multiple accept=".pdf,.docx,.txt,.md,.srt,.vtt,.mp3,.m4a,.wav,.mp4,.mov" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void addFiles(f); }} />
    </label>
    {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    {items.length > 0 && <ul className="mt-3 space-y-2" aria-label="Import queue">{items.map((i) => <li key={i.key} className="rounded-md border p-2 text-sm" data-state={i.state}>
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-all font-medium">{i.name}</span><span className={i.state === "failed" ? "text-destructive" : i.state === "indexed" ? "text-primary" : "text-muted-foreground"}>{LABEL[i.state]}</span></div>
      {i.state === "uploading" && <Progress value={i.progress} className="mt-2 h-1.5" />}
      {i.note && <p className="mt-1 text-xs text-muted-foreground">{i.note}</p>}
      {i.state === "failed" && (i.file || i.sourceId) && <Button size="sm" variant="outline" className="mt-2" onClick={() => void runOne(i, true).then(onChange)}><RotateCw className="h-3 w-3" /> Retry</Button>}
    </li>)}</ul>}
  </div>;
}
