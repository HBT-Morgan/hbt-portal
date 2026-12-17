import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Circle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { confirmDeletion, logEvent, runOutboxNow, runRetentionNow, securityOverview } from "@/lib/security.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/_authenticated/_portal/admin/security")({
  head: () => ({ meta: [{ title: "Security | Admin" }, { name: "description", content: "Security status, settings and audit log." }, { property: "og:title", content: "Security | Admin" }, { property: "og:description", content: "Security status, settings and audit log." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: SecurityAdmin,
});

function SecurityAdmin() {
  const { org } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const overviewFn = useServerFn(securityOverview);
  const overview = useQuery({ queryKey: ["security-overview"], queryFn: () => overviewFn() });
  const { data: s } = useQuery({ queryKey: ["security-settings-admin"], queryFn: async () => (await supabase.from("security_settings").select("*").eq("org_id", org.id).maybeSingle()).data });
  const jobs = useQuery({ queryKey: ["job-runs"], queryFn: async () => (await supabase.from("job_runs").select("*")).data ?? [] });
  const log = useServerFn(logEvent);
  const retention = useServerFn(runRetentionNow);
  const outbox = useServerFn(runOutboxNow);
  const decide = useServerFn(confirmDeletion);
  const [f, setF] = useState({ staff: 1440, absolute: 168, member: 30, retention: 90, badge: false, npp: "", signup: true });
  useEffect(() => { if (s) setF({ staff: s.idle_minutes_staff, absolute: s.staff_absolute_session_hours, member: s.idle_minutes_member, retention: s.mend_retention_days, badge: s.show_hipaa_badge, npp: s.npp_url ?? "", signup: s.allow_public_signup }); }, [s]);

  async function save() {
    if (f.badge && !/^https:\/\//.test(f.npp)) { toast.error("Add an https link to your Notice of Privacy Practices first."); return; }
    if (f.badge && !s?.show_hipaa_badge && !window.confirm("Only turn this on once Business Associate Agreements are signed with ALL vendors that handle client data (hosting, database, AI, GoHighLevel, video, email). Continue?")) return;
    const { error } = await supabase.from("security_settings").update({ idle_minutes_staff: f.staff, staff_absolute_session_hours: f.absolute, idle_minutes_member: f.member, mend_retention_days: f.retention, show_hipaa_badge: f.badge, npp_url: f.npp.trim() || null, allow_public_signup: f.signup, updated_at: new Date().toISOString() }).eq("org_id", org.id);
    if (error) { toast.error("Check the values: staff 1/8/24 hours, staff lifetime 1/7 days, members 5–30 min, retention 1–3650 days."); return; }
    await log({ data: { action: "settings.change", recordType: "security_settings" } });
    toast.success("Saved");
    qc.invalidateQueries({ queryKey: ["security-settings-admin"] }); qc.invalidateQueries({ queryKey: ["security-settings"] }); qc.invalidateQueries({ queryKey: ["trust-settings"] });
  }

  const people = overview.data?.people ?? [];
  const covered = people.filter((p) => p.mfa).length;
  const admins = people.filter((p) => p.role === "admin");
  const adminsCovered = admins.filter((p) => p.mfa).length;
  const run = (job: string) => jobs.data?.find((j) => j.job === job);
  const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : "never");
  const ret = run("mend_retention"), out = run("ghl_outbox");
  const outRes = (out?.result ?? {}) as { done?: number; retried?: number; dead?: number; notConnected?: boolean; error?: string };
  const checks = [
    { ok: admins.length > 0 && adminsCovered === admins.length, label: `Admins: ${admins.length} · ${adminsCovered} of ${admins.length} with two-step sign-in`, note: "Manage under Admin → Team." },
    { ok: people.length > 0 && covered === people.length, label: `Two-step sign-in: ${covered} of ${people.length} admins/therapists enrolled`, note: "Required at next sign-in; admin and therapist data stays locked until verified." },
    { ok: [60, 480, 1440].includes(s?.idle_minutes_staff ?? 0) && (s?.idle_minutes_member ?? 99) <= 30, label: `Idle sign-out: staff ${(s?.idle_minutes_staff ?? 1440) / 60} h, members ${s?.idle_minutes_member ?? "–"} min; staff lifetime ${(s?.staff_absolute_session_hours ?? 168) / 24} days, member lifetime ${s?.absolute_session_hours ?? 12} h` },
    { ok: (s?.mend_retention_days ?? 0) > 0 && !!ret?.ok, label: `Healing Guide retention: ${s?.mend_retention_days ?? "–"} days · runs daily · last cleanup ${when(ret?.last_run_at)}${ret ? ` (${ret.ok ? `${(ret.result as { deleted?: number }).deleted ?? 0} removed` : "failed"})` : ""}` },
    { ok: !!out?.ok, label: `GoHighLevel send queue: sends on every new item, retries hourly · last run ${when(out?.last_run_at)}${out ? ` (${out.ok ? (outRes.notConnected ? "not connected" : `${outRes.done ?? 0} sent, ${outRes.retried ?? 0} retrying, ${outRes.dead ?? 0} failed`) : "error"})` : ""}`, note: out ? undefined : "Starts once the portal is published." },
    { ok: !!s?.last_audit_export_at, label: `Last audit export: ${when(s?.last_audit_export_at)}` },
    { ok: s?.linter_open_findings === 0, label: `Security scan: ${s?.last_linter_check_at ? `${s.linter_open_findings ?? "?"} open finding(s), checked ${new Date(s.last_linter_check_at).toLocaleDateString()}` : "not recorded"}` },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold">Security</h1>
        <p className="mt-1 text-sm text-muted-foreground">Technical safeguards for client privacy. These support, but don't by themselves make, HIPAA compliance.</p>
      </div>
      <section className="rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Status</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {checks.map((c) => <li key={c.label} className="flex items-start gap-2">{c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-primary" /> : <Circle className="mt-0.5 h-4 w-4 text-muted-foreground" />}<span>{c.label}{c.note && <span className="text-muted-foreground"> {c.note}</span>}</span></li>)}
        </ul>
        {people.length > 0 && <ul className="mt-3 divide-y rounded-lg border text-sm">{people.map((p) => <li key={p.email} className="flex justify-between p-2"><span>{p.email} <span className="text-muted-foreground">· {p.role === "partner" ? "therapist" : p.role}</span></span><span className={p.mfa ? "text-primary" : "text-muted-foreground"}>{p.mfa ? "MFA on" : "enrolls at next sign-in"}</span></li>)}</ul>}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Settings</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="staff-idle">Idle sign-out, admins &amp; therapists</Label><select id="staff-idle" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={f.staff} onChange={(e) => setF({ ...f, staff: Number(e.target.value) })}><option value={60}>1 hour</option><option value={480}>8 hours</option><option value={1440}>24 hours</option></select></div>
          <div className="space-y-1"><Label htmlFor="staff-lifetime">Staff session lifetime</Label><select id="staff-lifetime" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={f.absolute} onChange={(e) => setF({ ...f, absolute: Number(e.target.value) })}><option value={24}>1 day</option><option value={168}>7 days</option></select></div>
          <div className="space-y-1"><Label>Idle sign-out, members (min)</Label><Input type="number" min={5} max={30} value={f.member} onChange={(e) => setF({ ...f, member: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Delete Healing Guide threads after (days)</Label><Input type="number" min={1} max={3650} value={f.retention} onChange={(e) => setF({ ...f, retention: Number(e.target.value) })} /></div>
        </div>
        <div className="rounded-lg border p-4">
          <label className="flex items-center gap-3 text-sm font-semibold"><Switch checked={f.signup} onCheckedChange={(signup) => setF({ ...f, signup })} /> Allow public sign-up</label>
          <p className="mt-2 text-xs text-muted-foreground">When on, anyone can create a free account at /signup (podcast, Healing Guide and free guides only). When off, /signup shows "Sign-up is by invitation" and sign-in keeps working. Free Tools website intake can still provision free members when this is off; it never grants paid access.</p>
        </div>
        <div className="rounded-lg border border-destructive/40 p-4">
          <label className="flex items-center gap-3 text-sm font-semibold"><Switch checked={f.badge} onCheckedChange={(badge) => setF({ ...f, badge })} /> Show HIPAA badge</label>
          <p className="mt-2 flex gap-2 text-xs text-muted-foreground"><AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />Only enable once Business Associate Agreements are signed with all vendors. When on, the footer shows "HIPAA-aligned safeguards" and a link to your Notice of Privacy Practices.</p>
          <div className="mt-3 space-y-1"><Label>Notice of Privacy Practices URL</Label><Input placeholder="https://…" value={f.npp} onChange={(e) => setF({ ...f, npp: e.target.value })} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={save}>Save settings</Button>
          <Button variant="outline" onClick={async () => { await log({ data: { action: "auth.sign_out_all" } }); await qc.cancelQueries(); qc.clear(); await supabase.auth.signOut({ scope: "global" }); navigate({ to: "/auth", replace: true }); }}>Sign out everywhere</Button>
          <Button variant="outline" onClick={async () => { const r = await retention(); toast.success(`Removed ${r.deleted} expired conversation(s)`); jobs.refetch(); }}>Run retention cleanup now</Button>
          <Button variant="outline" onClick={async () => { const r = await outbox(); toast.success(r.notConnected ? "GoHighLevel isn't connected" : `Sent ${r.done}, retrying ${r.retried}`); jobs.refetch(); }}>Send GoHighLevel queue now</Button>
        </div>
      </section>

      {!!overview.data?.deletionRequests.length && (
        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Account deletion requests</h2>
          <ul className="mt-3 divide-y text-sm">
            {overview.data.deletionRequests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{r.email} · {new Date(r.requested_at).toLocaleDateString()}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" className="text-destructive" onClick={async () => { if (!window.confirm(`Permanently delete ${r.email}? Profile, photo and chat history are removed; session rows are anonymized.`)) return; await decide({ data: { requestId: r.id, decision: "completed" } }); toast.success("Account deleted"); overview.refetch(); }}>Confirm deletion</Button>
                  <Button size="sm" variant="ghost" onClick={async () => { await decide({ data: { requestId: r.id, decision: "declined" } }); overview.refetch(); }}>Decline</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AuditLog orgId={org.id} />
    </div>
  );
}

function AuditLog({ orgId }: { orgId: string }) {
  const log = useServerFn(logEvent);
  const qc = useQueryClient();
  const [action, setAction] = useState("");
  const [role, setRole] = useState("");
  const [from, setFrom] = useState(() => new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [showTest, setShowTest] = useState(false);
  const { data } = useQuery({
    queryKey: ["audit-log", action, role, from, to, showTest],
    queryFn: async () => {
      let q = supabase.from("audit_log").select("*").gte("created_at", `${from}T00:00:00Z`).lte("created_at", `${to}T23:59:59Z`).order("created_at", { ascending: false }).limit(1000);
      if (action) q = q.ilike("action", `${action}%`);
      if (role) q = q.eq("actor_role", role);
      if (!showTest) q = q.eq("is_test", false);
      return (await q).data ?? [];
    },
  });
  const ids = [...new Set((data ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: names } = useQuery({ queryKey: ["audit-names", ids.join()], enabled: ids.length > 0, queryFn: async () => new Map(((await supabase.from("profiles").select("id, email").in("id", ids)).data ?? []).map((p) => [p.id, p.email])) });

  async function exportCsv() {
    const rows = (data ?? []).filter(r => !r.is_test);
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = ["time,actor,role,action,record_type,record_id,details,ip,user_agent", ...rows.map((r) => [r.created_at, r.actor_id ? names?.get(r.actor_id) ?? r.actor_id : "", r.actor_role === "partner" ? "therapist" : r.actor_role, r.action.replace(/^partner\./, "therapist."), r.record_type, r.record_id, JSON.stringify(r.meta), r.ip, r.user_agent].map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `hbt-audit-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
    await log({ data: { action: "export.csv", recordType: "audit_log", rows: rows.length } });
    await supabase.from("security_settings").update({ last_audit_export_at: new Date().toISOString() }).eq("org_id", orgId);
    qc.invalidateQueries({ queryKey: ["security-settings-admin"] });
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-semibold">Audit log</h2>
        <Button size="sm" variant="outline" onClick={exportCsv}>Export CSV</Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><Switch checked={showTest} onCheckedChange={setShowTest} /> Show test entries</label>
        <div className="space-y-1"><Label>Action starts with</Label><Input className="w-44" placeholder="e.g. session." value={action} onChange={(e) => setAction(e.target.value)} /></div>
        <div className="space-y-1"><Label>Role</Label><select className="h-9 rounded-md border bg-background px-2 text-sm" value={role} onChange={(e) => setRole(e.target.value)}><option value="">All</option><option value="admin">Admin</option><option value="partner">Therapist</option><option value="member">Member</option><option value="system">System</option><option value="anonymous">Anonymous</option></select></div>
        <div className="space-y-1"><Label>From</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1"><Label>To</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <div className="mt-4 max-h-[32rem] overflow-auto rounded-lg border">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-card"><tr className="border-b">{["Time", "Who", "Role", "Action", "Record", "IP"].map((h) => <th key={h} className="p-2 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {(data ?? []).map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="whitespace-nowrap p-2">{new Date(r.created_at).toLocaleString()}</td>
                <td className="p-2">{r.actor_id ? names?.get(r.actor_id) ?? r.actor_id.slice(0, 8) : "-"}</td>
                <td className="p-2">{r.actor_role === "partner" ? "therapist" : r.actor_role}</td>
                <td className="p-2 font-mono">{r.action.replace(/^partner\./, "therapist.")}{Object.keys(r.meta as object).length ? <span className="text-muted-foreground"> {JSON.stringify(r.meta)}</span> : null}</td>
                <td className="p-2">{r.record_type}{r.record_id ? ` · ${r.record_id.slice(0, 12)}` : ""}</td>
                <td className="p-2">{r.ip ?? ""}</td>
              </tr>
            ))}
            {!data?.length && <tr><td colSpan={6} className="p-3 text-muted-foreground">No entries.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
