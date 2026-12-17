import { PurchasesList } from "@/components/portal/PurchasesList";
import { formatUsPhone } from "@/lib/phone";
import { PreferredTherapist } from "@/components/portal/PreferredTherapist";
import { createFileRoute } from "@tanstack/react-router";
import { useAudit, useAuditView } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { setProgramAccess } from "@/lib/programs.functions";
import { useOrg } from "@/lib/portal";
import { addMember } from "@/lib/members.functions";
import { getGhlStatus, syncMemberFromGhl } from "@/lib/ghl/ghl.functions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/_portal/admin/members")({
  head: () => ({ meta: [{ title: "Clients | Healing Broken Trust Portal Admin" }, { property: "og:title", content: "Clients | Healing Broken Trust Portal Admin" }, { property: "og:description", content: "Manage HBT clients and access securely." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, {name:"description",content:"Manage HBT clients and access securely."}] }),
  component: MembersAdmin,
});

type Row = { user_id: string; role: "client_admin" | "member"; ghl_contact_id: string | null; email: string; name: string; phone: string | null; courses: Map<string, { status: string; source: string }> };

function MembersAdmin() {
  const { org, userId: me } = useOrg();
  const qc = useQueryClient();
  const add = useServerFn(addMember);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ email: "", firstName: "", lastName: "" });
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Row | null>(null);
  useAuditView("view.client_list", "org_members");
  useAuditView("view.client", "profiles", open?.user_id ?? "none");
  const key = ["admin-members", org.id];
  const ghlStatus = useServerFn(getGhlStatus);
  const { data: ghl } = useQuery({ queryKey: ["ghl-status"], queryFn: () => ghlStatus() });

  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [m, c, e] = await Promise.all([
        supabase.from("org_members").select("user_id, role, ghl_contact_id, created_at").eq("org_id", org.id).order("created_at", { ascending: false }),
        supabase.from("courses").select("id, title").eq("org_id", org.id).order("position"),
        supabase.from("course_enrollments").select("user_id, course_id, access_status, access_source").eq("org_id", org.id),
      ]);
      const ids = (m.data ?? []).map((x) => x.user_id);
      const { data: profiles } = ids.length ? await supabase.from("profiles").select("id, email, first_name, last_name, phone").in("id", ids) : { data: [] };
      const pmap = new Map((profiles ?? []).map((p) => [p.id, p]));
      const rows: Row[] = (m.data ?? []).map((x) => {
        const p = pmap.get(x.user_id);
        const courses = new Map<string, { status: string; source: string }>();
        (e.data ?? []).filter((en) => en.user_id === x.user_id).forEach((en) => courses.set(en.course_id, { status: en.access_status, source: en.access_source }));
        return { user_id: x.user_id, role: x.role, ghl_contact_id: x.ghl_contact_id, email: p?.email ?? "-", phone: p?.phone ?? null, name: [p?.first_name, p?.last_name].filter(Boolean).join(" "), courses };
      });
      return { rows, courses: c.data ?? [] };
    },
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await add({ data: { orgId: org.id, email: form.email, firstName: form.firstName || null, lastName: form.lastName || null, role: "member", courseIds } });
      toast.success("Member added. They can sign in using “First time here?” to set a password.");
      setForm({ email: "", firstName: "", lastName: "" });
      setCourseIds([]);
      qc.invalidateQueries({ queryKey: key });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAccess(row: Row, courseId: string, on: boolean) {
    const { error } = await supabase.from("course_enrollments").upsert(
      { org_id: org.id, user_id: row.user_id, course_id: courseId, access_status: on ? "active" : "revoked", access_source: "manual", updated_at: new Date().toISOString() },
      { onConflict: "course_id,user_id" },
    );
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries({ queryKey: key });
  }

  async function setRole(row: Row, role: "client_admin" | "member") {
    await supabase.from("org_members").update({ role }).eq("org_id", org.id).eq("user_id", row.user_id);
    qc.invalidateQueries({ queryKey: key });
    setOpen(null);
  }

  async function removeMember(row: Row) {
    if (!confirm(`Remove ${row.email} from this portal? Their course access will be removed.`)) return;
    await supabase.from("course_enrollments").delete().eq("org_id", org.id).eq("user_id", row.user_id);
    await supabase.from("member_entitlements").delete().eq("org_id", org.id).eq("user_id", row.user_id);
    await supabase.from("org_members").delete().eq("org_id", org.id).eq("user_id", row.user_id);
    qc.invalidateQueries({ queryKey: key });
    setOpen(null);
  }

  const rows = (data?.rows ?? []).filter((r) => !q || `${r.email} ${r.name} ${r.phone ?? ""} ${(r.phone ?? "").replace(/^\+1/, "")}`.toLowerCase().includes(q.toLowerCase()));
  const current = open ? data?.rows.find((r) => r.user_id === open.user_id) ?? open : null;

  return (
    <div>
      <h1 className="text-3xl font-semibold">Clients</h1>

      <form onSubmit={submit} className="mt-6 space-y-3 rounded-xl border bg-card p-5">
        <p className="font-semibold">Add client</p>
        <div className="grid gap-2 md:grid-cols-3">
          <Input type="email" required placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input placeholder="First name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
          <Input placeholder="Last name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </div>
        {data && data.courses.length > 0 && (
          <div className="flex flex-wrap gap-4">
            {data.courses.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={courseIds.includes(c.id)} onCheckedChange={(v) => setCourseIds((ids) => (v ? [...ids, c.id] : ids.filter((i) => i !== c.id)))} />
                {c.title}
              </label>
            ))}
          </div>
        )}
        <Button disabled={busy}>Add client</Button>
      </form>

      <Input className="mt-6" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-muted-foreground">
            <tr><th className="p-3">Member</th><th className="p-3">Phone</th><th className="p-3">Role</th><th className="p-3">Courses</th><th className="p-3">GHL</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.user_id} className="border-b last:border-0">
                <td className="p-3"><p className="font-medium">{r.name || r.email}</p>{r.name && <p className="text-xs text-muted-foreground">{r.email}</p>}</td>
                <td className="whitespace-nowrap p-3" data-client-phone>{r.phone ? <a className="hover:underline" href={`tel:${r.phone}`}>{formatUsPhone(r.phone)}</a> : <span className="text-muted-foreground">Not added</span>}</td>
                <td className="p-3">{r.role === "client_admin" ? "Admin" : "Member"}</td>
                <td className="p-3">{[...r.courses.values()].filter((c) => c.status === "active").length}</td>
                <td className="whitespace-nowrap p-3">{r.ghl_contact_id && ghl?.locationId ? <a className="text-terracotta underline" target="_blank" rel="noopener noreferrer" href={ghlContactUrl(ghl.locationId, r.ghl_contact_id)} data-ghl-link>View in GHL</a> : <span className="text-xs text-muted-foreground">Not linked yet</span>}</td>
                <td className="p-3 text-right"><Button size="sm" variant="outline" onClick={() => setOpen(r)}>Manage</Button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="p-3 text-muted-foreground">No members yet.</td></tr>}
          </tbody>
        </table>
      </div>

      {current && data && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>{current.name || current.email}</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{current.email}</p>
            <div className="space-y-2">
              <p className="text-sm font-semibold">Course access</p>
              {data.courses.map((c) => {
                const en = current.courses.get(c.id);
                return (
                  <label key={c.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span className="flex items-center gap-2">
                      <Checkbox checked={en?.status === "active"} onCheckedChange={(v) => toggleAccess(current, c.id, !!v)} />
                      {c.title}
                    </span>
                    {en && <span className="text-xs text-muted-foreground">via {en.source}</span>}
                  </label>
                );
              })}
            </div>
            <PreferredTherapist memberId={current.user_id} />
            <Entitlements orgId={org.id} userId={current.user_id} />
            <NoShows orgId={org.id} userId={current.user_id} />
            <div className="space-y-2"><h3 className="font-semibold">Purchases</h3><PurchasesList memberId={current.user_id} /></div>
            <GhlContact row={current} onSynced={() => qc.invalidateQueries({ queryKey: key })} />
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              {current.user_id !== me &&
                (current.role === "member" ? (
                  <Button variant="outline" size="sm" onClick={() => setRole(current, "client_admin")}>Make admin</Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setRole(current, "member")}>Make member</Button>
                ))}
              {current.user_id !== me && (
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => removeMember(current)}>Remove from portal</Button>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Product entitlements for one member, with manual grant/revoke. */
function Entitlements({ orgId, userId }: { orgId: string; userId: string }) {
  const qc = useQueryClient();
  const key = ["admin-entitlements", orgId, userId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [p, e] = await Promise.all([
        supabase.from("products").select("id, name, slug, status").eq("org_id", orgId).neq("slug", "therapy-session").order("position"),
        supabase.from("member_entitlements").select("product_id, status, source, updated_at").eq("org_id", orgId).eq("user_id", userId),
      ]);
      return { products: p.data ?? [], ents: new Map((e.data ?? []).map((x) => [x.product_id, x])) };
    },
  });
  const access = useServerFn(setProgramAccess);
  async function set(productId: string, on: boolean) {
    try {
      const r = await access({ data: { programId: productId, userId, action: on ? "grant_access" : "remove_access" } });
      if (r.creditDelta) toast.success(`${r.creditDelta > 0 ? "Added" : "Removed"} ${Math.abs(r.creditDelta)} session${Math.abs(r.creditDelta) === 1 ? "" : "s"}`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); return; }
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["member-access"] });
  }
  if (!data || data.products.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Programs</p>
      {data.products.map((p) => {
        const en = data.ents.get(p.id);
        return (
          <label key={p.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <Checkbox checked={en?.status === "active"} disabled={p.status === "archived" && en?.status !== "active"} onCheckedChange={(v) => set(p.id, !!v)} />
              {p.name}
            </span>
            {en && <span className="text-xs text-muted-foreground">{en.status === "active" ? "active" : "revoked"} · via {en.source}</span>}
          </label>
        );
      })}
    </div>
  );
}

/** GHL contact link + "Sync from GHL". Works (queues) even when GHL is not connected. */
function GhlContact({ row, onSynced }: { row: Row; onSynced: () => void }) {
  const status = useServerFn(getGhlStatus);
  const sync = useServerFn(syncMemberFromGhl);
  const { data } = useQuery({ queryKey: ["ghl-status"], queryFn: () => status() });
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const r = await sync({ data: { userId: row.user_id } });
      if (r.ok) toast.success("Synced from GoHighLevel"); else toast.message(r.error ?? "Sync queued");
      onSynced();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <p className="text-sm font-semibold">GoHighLevel contact</p>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        {row.ghl_contact_id && data?.locationId ? (
          <a className="text-terracotta underline" target="_blank" rel="noopener noreferrer" href={ghlContactUrl(data.locationId, row.ghl_contact_id)}>View in GHL</a>
        ) : (
          <span className="text-muted-foreground">{row.ghl_contact_id ? `Contact ${row.ghl_contact_id}` : "Not linked yet"}</span>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={run}>Sync from GHL</Button>
      </div>
      {data && !data.connected && <p className="text-xs text-muted-foreground">GoHighLevel isn't connected yet, syncs are queued.</p>}
    </div>
  );
}

function NoShows({ orgId, userId }: { orgId: string; userId: string }) {
  const { data } = useQuery({
    queryKey: ["member-no-shows", orgId, userId],
    queryFn: async () => (await supabase.from("sessions").select("id, starts_at, no_show_marked_at, therapists(display_name)").eq("org_id", orgId).eq("member_user_id", userId).eq("status", "no_show").order("starts_at", { ascending: false })).data ?? [],
  });
  return (
    <div className="mt-6">
      <h3 className="font-semibold">No-shows <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs">{data?.length ?? 0}</span></h3>
      {data?.length === 0 && <p className="mt-1 text-sm text-muted-foreground">None.</p>}
      <ul className="mt-2 space-y-1 text-sm">
        {(data ?? []).map((s) => <li key={s.id} className="rounded-lg border p-2">{new Date(s.starts_at).toLocaleString()} · {(s.therapists as { display_name?: string } | null)?.display_name ?? "Therapist"}{s.no_show_marked_at ? ` · marked ${new Date(s.no_show_marked_at).toLocaleDateString()}` : ""}</li>)}
      </ul>
    </div>
  );
}

/** Direct link to a contact in the GHL app. */
function ghlContactUrl(locationId: string, contactId: string) {
  return `https://app.gohighlevel.com/v2/location/${encodeURIComponent(locationId)}/contacts/detail/${encodeURIComponent(contactId)}`;
}
