import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { EVENT_COLS, KIND_LABEL } from "@/components/portal/Events";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/_authenticated/_portal/admin/events")({
  head: () => ({ meta: [{ title: "Support Groups | Admin" }, { name: "description", content: "Manage support groups, workshops and intensives." }] }),
  component: EventsAdmin,
});

function EventsAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const key = ["admin-events", org.id];
  const [editing, setEditing] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [ev, urls, pr, pe] = await Promise.all([
        supabase.from("program_events").select(EVENT_COLS).eq("org_id", org.id).eq("kind", "support_group").order("position"),
        supabase.rpc("event_join_urls"),
        supabase.from("products").select("id, name").eq("org_id", org.id).order("position"),
        supabase.from("product_events").select("*").eq("org_id", org.id),
      ]);
      const join = new Map((urls.data ?? []).map((u) => [u.event_id, u.join_url]));
      return { events: (ev.data ?? []).map((e) => ({ ...e, join_url: join.get(e.id) ?? null })), products: pr.data ?? [], links: pe.data ?? [] };
    },
  });
  const done = () => { setEditing(null); qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ["events"] }); qc.invalidateQueries({ queryKey: ["member-access"] }); };

  async function move(i: number, dir: -1 | 1) {
    const list = data!.events; const a = list[i]!, b = list[i + dir]!;
    await Promise.all([
      supabase.from("program_events").update({ position: b.position }).eq("id", a.id),
      supabase.from("program_events").update({ position: a.position === b.position ? a.position + dir : a.position }).eq("id", b.id),
    ]);
    done();
  }

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Support Groups</h1>
        <Button onClick={() => setEditing("new")}>New support group</Button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Join links are only ever shown to members whose program includes the group. Workshops are managed under Workshops.</p>
      {editing === "new" && data && <Editor products={data.products} linked={[]} onDone={done} />}
      <div className="mt-6 space-y-3">
        {data?.events.map((e, i) => (
          <div key={e.id} className="rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{e.title} {!e.published && <span className="ml-2 text-xs text-muted-foreground">(hidden)</span>}</p>
                <p className="text-sm text-muted-foreground">
                  {[KIND_LABEL[e.kind], e.format, e.schedule_text, e.join_url ? "join link set" : "no join link"].filter(Boolean).join(" · ")}
                </p>
                <p className="text-xs text-muted-foreground">In: {data.links.filter((l) => l.event_id === e.id).map((l) => data.products.find((p) => p.id === l.product_id)?.name).join(", ") || "no program"}</p>
              </div>
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" disabled={i === data.events.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(editing === e.id ? null : e.id)}>Edit</Button>
              </div>
            </div>
            {editing === e.id && <Editor ev={e} products={data.products} linked={data.links.filter((l) => l.event_id === e.id).map((l) => l.product_id)} onDone={done} />}
          </div>
        ))}
      </div>
    </div>
  );
}

type Ev = { id: string; title: string; kind: string; format: string | null; description: string | null; schedule_text: string | null; next_starts_at: string | null; join_url: string | null; location: string | null; published: boolean; position: number };

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function Editor({ ev, products, linked, onDone }: { ev?: Ev; products: { id: string; name: string }[]; linked: string[]; onDone: () => void }) {
  const { org } = useOrg();
  const [f, setF] = useState({
    title: ev?.title ?? "", kind: ev?.kind ?? "support_group", format: ev?.format ?? "", description: ev?.description ?? "", schedule_text: ev?.schedule_text ?? "Schedule coming soon",
    next_starts_at: toLocalInput(ev?.next_starts_at ?? null), join_url: ev?.join_url ?? "", location: ev?.location ?? "", published: ev?.published ?? true,
  });
  const [ps, setPs] = useState(linked);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!f.title.trim()) { toast.error("Title is required"); return; }
    if (f.join_url && !/^https:\/\//.test(f.join_url)) { toast.error("Join link must start with https://"); return; }
    setBusy(true);
    const row = { ...f, org_id: org.id, format: f.format || null, description: f.description || null, schedule_text: f.schedule_text || null, join_url: f.join_url || null, location: f.location || null, next_starts_at: f.next_starts_at ? new Date(f.next_starts_at).toISOString() : null };
    const res = ev ? await supabase.from("program_events").update(row).eq("id", ev.id).select("id").single() : await supabase.from("program_events").insert({ ...row, position: 999 }).select("id").single();
    if (res.error || !res.data) { setBusy(false); toast.error(res.error?.message ?? "Failed"); return; }
    await supabase.from("product_events").delete().eq("event_id", res.data.id);
    if (ps.length) await supabase.from("product_events").insert(ps.map((product_id) => ({ product_id, event_id: res.data.id, org_id: org.id })));
    setBusy(false);
    toast.success("Saved");
    onDone();
  }
  async function remove() {
    if (!ev || !confirm(`Delete ${ev.title}?`)) return;
    await supabase.from("program_events").delete().eq("id", ev.id);
    onDone();
  }

  return (
    <div className="mt-4 space-y-3 rounded-xl border bg-background p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1"><Label>Title</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="space-y-1"><Label>Format</Label><Input value={f.format} placeholder="Live · Online only" onChange={(e) => setF({ ...f, format: e.target.value })} /></div>
        <div className="space-y-1"><Label>Schedule</Label><Input value={f.schedule_text} placeholder="Tuesdays 7pm ET" onChange={(e) => setF({ ...f, schedule_text: e.target.value })} /></div>
        <div className="space-y-1"><Label>Next session (optional)</Label><Input type="datetime-local" value={f.next_starts_at} onChange={(e) => setF({ ...f, next_starts_at: e.target.value })} /></div>
        <div className="space-y-1"><Label>Join link (only entitled members see it)</Label><Input value={f.join_url} placeholder="https://" onChange={(e) => setF({ ...f, join_url: e.target.value })} /></div>
        <div className="space-y-1"><Label>Location (optional)</Label><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></div>
        <label className="flex items-center gap-2 self-end text-sm"><Switch checked={f.published} onCheckedChange={(published) => setF({ ...f, published })} /> Visible to members</label>
      </div>
      <div className="space-y-1"><Label>Description</Label><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">Included in</p>
        {products.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><Checkbox checked={ps.includes(p.id)} onCheckedChange={(v) => setPs(v ? [...ps, p.id] : ps.filter((x) => x !== p.id))} /> {p.name}</label>)}
      </div>
      <div className="flex gap-2">
        <Button onClick={save} disabled={busy}>Save</Button>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        {ev && <Button variant="ghost" className="ml-auto text-destructive" onClick={remove}>Delete</Button>}
      </div>
    </div>
  );
}
