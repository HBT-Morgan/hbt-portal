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

type Ep = Database["public"]["Tables"]["podcast_episodes"]["Row"];

export const Route = createFileRoute("/_authenticated/_portal/admin/podcast")({
  head: () => ({ meta: [{ title: "Podcast | Admin" }, { name: "description", content: "Manage podcast episodes." }] }),
  component: PodcastAdmin,
});

const FIELDS: [keyof Ep, string][] = [
  ["title", "Title"], ["key", "Key (used in links, e.g. 7 or b1)"], ["label", "Label"], ["badge", "Badge"],
  ["artwork_url", "Artwork URL"], ["libsyn_id", "Libsyn episode ID"], ["spotify_url", "Spotify URL"], ["apple_url", "Apple Podcasts URL"], ["iheart_url", "iHeart URL"],
];

function PodcastAdmin() {
  const { org, modules } = useOrg();
  const qc = useQueryClient();
  const key = ["admin-podcast", org.id];
  const [open, setOpen] = useState<string | null>(null);
  const { data } = useQuery({ queryKey: key, queryFn: async () => (await supabase.from("podcast_episodes").select("*").eq("org_id", org.id).order("position")).data ?? [] });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  async function move(i: number, dir: -1 | 1) {
    const list = data ?? [];
    const a = list[i], b = list[i + dir];
    if (!a || !b) return;
    await Promise.all([supabase.from("podcast_episodes").update({ position: b.position }).eq("id", a.id), supabase.from("podcast_episodes").update({ position: a.position }).eq("id", b.id)]);
    refresh();
  }
  async function add() {
    const n = (data ?? []).filter((e) => !e.is_bonus).length + 1;
    const { data: row, error } = await supabase.from("podcast_episodes").insert({ org_id: org.id, key: String(n), number: n, title: `New episode ${n}`, badge: String(n).padStart(2, "0"), label: `Episode ${String(n).padStart(2, "0")}`, position: (data?.at(-1)?.position ?? 0) + 1, published: false }).select().single();
    if (error) { toast.error(error.message); return; }
    setOpen(row.id);
    refresh();
  }
  async function setRequires(v: boolean) {
    const { error } = await supabase.rpc("set_module_requires_entitlement", { _org: org.id, _module: "podcast", _value: v });
    if (error) toast.error(error.message); else { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["org-ctx"] }); }
  }

  return (
    <div>
      <div className="flex items-center justify-between"><h1 className="text-3xl font-semibold">Podcast</h1><Button onClick={add}>Add episode</Button></div>
      <label className="mt-4 flex items-center gap-2 text-sm">
        <Switch checked={modules.podcast.requiresEntitlement} onCheckedChange={setRequires} /> Require a product to listen
      </label>
      <p className="mt-1 text-xs text-muted-foreground">Bonus episodes always show first for members, then numbered episodes in this order.</p>
      <ul className="mt-6 space-y-2">
        {data?.map((e, i) => (
          <li key={e.id} className="rounded-xl border bg-card">
            <div className="flex items-center gap-3 p-3">
              <div className="flex flex-col"><button aria-label="Move up" onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></button><button aria-label="Move down" onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></button></div>
              <span className="w-10 text-center font-mono text-sm">{e.badge}</span>
              <span className="min-w-0 flex-1 truncate">{e.title}{!e.published && <span className="ml-2 text-xs text-muted-foreground">hidden</span>}</span>
              <Button size="sm" variant="outline" onClick={() => setOpen(open === e.id ? null : e.id)}>{open === e.id ? "Close" : "Edit"}</Button>
            </div>
            {open === e.id && <EpisodeEditor ep={e} onDone={refresh} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function EpisodeEditor({ ep, onDone }: { ep: Ep; onDone: () => void }) {
  const [f, setF] = useState<Ep>(ep);
  async function save() {
    const { id, org_id, created_at, ...rest } = f;
    void org_id; void created_at;
    const clean = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === "" ? null : v])) as Partial<Ep>;
    const { error } = await supabase.from("podcast_episodes").update({ ...clean, key: f.key, title: f.title, number: f.is_bonus ? null : Number(f.number) || null }).eq("id", id);
    if (error) toast.error(error.message.includes("unique") ? "That key is already used." : error.message); else { toast.success("Saved"); onDone(); }
  }
  async function remove() {
    if (!confirm(`Delete "${ep.title}"?`)) return;
    await supabase.from("podcast_episodes").delete().eq("id", ep.id);
    onDone();
  }
  return (
    <div className="space-y-3 border-t p-4">
      <div className="grid gap-3 md:grid-cols-2">
        {FIELDS.map(([k, label]) => (
          <div key={k} className="space-y-1"><Label>{label}</Label><Input value={(f[k] as string | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
        ))}
        <div className="space-y-1"><Label>Number</Label><Input type="number" value={f.number ?? ""} disabled={f.is_bonus} onChange={(e) => setF({ ...f, number: e.target.value ? Number(e.target.value) : null })} /></div>
      </div>
      <div className="space-y-1"><Label>Description</Label><Textarea value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="flex flex-wrap gap-6 text-sm">
        <label className="flex items-center gap-2"><Switch checked={f.is_bonus} onCheckedChange={(v) => setF({ ...f, is_bonus: v })} /> Bonus episode</label>
        <label className="flex items-center gap-2"><Switch checked={f.published} onCheckedChange={(v) => setF({ ...f, published: v })} /> Visible to members</label>
      </div>
      <div className="flex gap-2"><Button onClick={save}>Save episode</Button><Button variant="ghost" className="ml-auto text-destructive" onClick={remove}>Delete</Button></div>
    </div>
  );
}
