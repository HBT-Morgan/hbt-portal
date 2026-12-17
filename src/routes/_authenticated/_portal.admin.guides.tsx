import { FreeToolsContentAdmin } from "@/components/free-tools/FreeToolsAdmin";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type Col = Database["public"]["Tables"]["download_collections"]["Row"];
type File_ = Database["public"]["Tables"]["download_files"]["Row"];

export const Route = createFileRoute("/_authenticated/_portal/admin/guides")({
  head: () => ({ meta: [{ title: "Guides & Tools | Admin" }, { name: "description", content: "Manage guide and tool collections and files." }] }),
  component: GuidesAdmin,
});

async function swap<T extends { id: string; position: number }>(table: "download_collections" | "download_files", list: T[], i: number, dir: -1 | 1) {
  const a = list[i], b = list[i + dir];
  if (!a || !b) return;
  await Promise.all(list.map((x, idx) => {
    const pos = idx === i ? i + dir : idx === i + dir ? i : idx;
    return x.position === pos ? null : supabase.from(table).update({ position: pos }).eq("id", x.id);
  }));
}

function GuidesAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const key = ["admin-downloads", org.id];
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [c, f] = await Promise.all([
        supabase.from("download_collections").select("*").eq("org_id", org.id).order("position"),
        supabase.from("download_files").select("*").eq("org_id", org.id).order("position"),
      ]);
      return { cols: c.data ?? [], files: f.data ?? [] };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  async function create() {
    if (!title.trim()) return;
    const { error } = await supabase.from("download_collections").insert({ org_id: org.id, title: title.trim(), position: data?.cols.length ?? 0 });
    if (error) { toast.error(error.message); return; }
    setTitle("");
    refresh();
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">Guides &amp; Tools</h1>
      <FreeToolsContentAdmin />
      <div className="mt-6 flex gap-2 rounded-xl border bg-card p-4">
        <Input placeholder="New collection title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button onClick={create}>Add collection</Button>
      </div>
      <div className="mt-6 space-y-3">
        {data?.cols.map((c, i) => (
          <div key={c.id} className="rounded-xl border bg-card">
            <div className="flex items-center gap-2 p-4">
              <div className="flex flex-col">
                <button aria-label="Move up" onClick={async () => { await swap("download_collections", data.cols, i, -1); refresh(); }}><ArrowUp className="h-4 w-4" /></button>
                <button aria-label="Move down" onClick={async () => { await swap("download_collections", data.cols, i, 1); refresh(); }}><ArrowDown className="h-4 w-4" /></button>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{c.title}</p>
                <p className="text-xs text-muted-foreground">{c.access === "free" ? "Free for members" : "Requires product"} · {data.files.filter((f) => f.collection_id === c.id).length} files{c.published ? "" : " · hidden"}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? "Close" : "Edit"}</Button>
            </div>
            {open === c.id && <CollectionEditor col={c} files={data.files.filter((f) => f.collection_id === c.id)} onChange={refresh} />}
          </div>
        ))}
        {data?.cols.length === 0 && <p className="text-muted-foreground">No collections yet.</p>}
      </div>
    </div>
  );
}

function CollectionEditor({ col, files, onChange }: { col: Col; files: File_[]; onChange: () => void }) {
  const { org } = useOrg();
  const [f, setF] = useState({ title: col.title, description: col.description ?? "", cover_url: col.cover_url ?? "", access: col.access, show_when_locked: col.show_when_locked, published: col.published });
  const [file, setFile] = useState({ title: "", description: "", external_url: "" });
  const [busy, setBusy] = useState(false);

  async function save() {
    const { error } = await supabase.from("download_collections").update({ ...f, description: f.description || null, cover_url: f.cover_url || null }).eq("id", col.id);
    if (error) toast.error(error.message); else { toast.success("Saved"); onChange(); }
  }
  async function uploadCover(fl: File) {
    const path = `${org.id}/download-cover-${Date.now()}-${fl.name.replace(/[^\w.-]/g, "_")}`;
    const { error } = await supabase.storage.from("branding").upload(path, fl);
    if (error) { toast.error(error.message); return; }
    setF((x) => ({ ...x, cover_url: supabase.storage.from("branding").getPublicUrl(path).data.publicUrl }));
  }
  async function addFile(upload?: File) {
    const t = file.title.trim() || upload?.name;
    if (!t) { toast.error("Give the file a title"); return; }
    if (!upload && !/^https:\/\//.test(file.external_url)) { toast.error("Choose a file or enter an https:// link"); return; }
    setBusy(true);
    let file_path: string | null = null;
    if (upload) {
      file_path = `${org.id}/${col.id}/${Date.now()}-${upload.name.replace(/[^\w.-]/g, "_")}`;
      const { error } = await supabase.storage.from("downloads").upload(file_path, upload);
      if (error) { setBusy(false); toast.error(error.message); return; }
    }
    const ext = upload?.name.split(".").pop()?.toLowerCase() ?? "link";
    const { error } = await supabase.from("download_files").insert({ org_id: org.id, collection_id: col.id, title: t, description: file.description || null, file_path, external_url: upload ? null : file.external_url, file_type: ext, position: files.length });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setFile({ title: "", description: "", external_url: "" });
    onChange();
  }
  async function removeFile(x: File_) {
    if (!confirm(`Delete ${x.title}?`)) return;
    if (x.file_path) await supabase.storage.from("downloads").remove([x.file_path]);
    await supabase.from("download_files").delete().eq("id", x.id);
    onChange();
  }
  async function removeCol() {
    if (!confirm(`Delete ${col.title} and its files?`)) return;
    const paths = files.map((x) => x.file_path).filter((p): p is string => !!p);
    if (paths.length) await supabase.storage.from("downloads").remove(paths);
    await supabase.from("download_collections").delete().eq("id", col.id);
    onChange();
  }

  return (
    <div className="space-y-5 border-t p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1"><Label>Title</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="space-y-1"><Label>Cover image</Label><Input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && uploadCover(e.target.files[0])} /></div>
      </div>
      <div className="space-y-1"><Label>Description</Label><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="flex flex-wrap gap-6 text-sm">
        <label className="flex items-center gap-2"><Switch checked={f.access === "entitled"} onCheckedChange={(v) => setF({ ...f, access: v ? "entitled" : "free" })} /> Requires a product</label>
        <label className="flex items-center gap-2"><Switch checked={f.show_when_locked} onCheckedChange={(v) => setF({ ...f, show_when_locked: v })} /> Show when locked</label>
        <label className="flex items-center gap-2"><Switch checked={f.published} onCheckedChange={(v) => setF({ ...f, published: v })} /> Visible to members</label>
      </div>
      <div className="flex gap-2"><Button onClick={save}>Save collection</Button><Button variant="ghost" className="ml-auto text-destructive" onClick={removeCol}>Delete collection</Button></div>

      <div>
        <p className="text-sm font-semibold">Files</p>
        <ul className="mt-2 divide-y rounded-md border">
          {files.map((x, i) => (
            <li key={x.id} className="flex items-center gap-2 p-3 text-sm">
              <div className="flex flex-col">
                <button aria-label="Move up" onClick={async () => { await swap("download_files", files, i, -1); onChange(); }}><ArrowUp className="h-3 w-3" /></button>
                <button aria-label="Move down" onClick={async () => { await swap("download_files", files, i, 1); onChange(); }}><ArrowDown className="h-3 w-3" /></button>
              </div>
              <span className="flex-1">{x.title} <span className="text-xs uppercase text-muted-foreground">{x.file_type}</span></span>
              <Button size="sm" variant="ghost" onClick={() => removeFile(x)}>Remove</Button>
            </li>
          ))}
          {files.length === 0 && <li className="p-3 text-sm text-muted-foreground">No files yet.</li>}
        </ul>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <Input placeholder="File title" value={file.title} onChange={(e) => setFile({ ...file, title: e.target.value })} />
          <Input placeholder="Short description (optional)" value={file.description} onChange={(e) => setFile({ ...file, description: e.target.value })} />
          <Input type="file" disabled={busy} aria-label="Upload file" onChange={(e) => e.target.files?.[0] && addFile(e.target.files[0])} />
          <div className="flex gap-2"><Input placeholder="…or https:// link" value={file.external_url} onChange={(e) => setFile({ ...file, external_url: e.target.value })} /><Button variant="outline" disabled={busy} onClick={() => addFile()}>Add link</Button></div>
        </div>
      </div>
    </div>
  );
}
