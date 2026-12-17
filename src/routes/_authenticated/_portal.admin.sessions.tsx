import { WaitlistQueue } from "@/components/portal/WaitlistQueue";
import { createFileRoute } from "@tanstack/react-router";
import { useAudit, useAuditView } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { bookSession, cancelSession, rescheduleSession } from "@/lib/scheduling/sessions.functions";
import { addDaysYmd, formatInTz, isoWeekday, ymdInTz, zonedToUtc } from "@/lib/scheduling/time";
import { SlotPicker, localTz } from "@/components/portal/SlotPicker";
import { TestBadge } from "@/components/portal/Events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NoShowReport, PricingSettings } from "@/components/portal/admin/SessionsAdminExtras";
import { creditsLabel } from "@/lib/credits";
import { ToSchedule } from "@/components/portal/admin/ToSchedule";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/_portal/admin/sessions")({
  head: () => ({ meta: [{ title: "Sessions | Admin" }, { name: "description", content: "Sessions across all therapists." }, { property: "og:title", content: "Sessions | Admin" }, { property: "og:description", content: "Sessions across all therapists." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: SessionsAdmin,
});

const STATUS: Record<string, string> = { booked: "Booked", confirmed: "Confirmed", completed: "Completed", no_show: "No-show", cancelled: "Cancelled" };
const ALL = "__all";

function SessionsAdmin() {
  const { org } = useOrg();
  useAuditView("view.session_list", "sessions");
  const qc = useQueryClient();
  const tz = localTz();
  const [therapist, setTherapist] = useState(ALL);
  const [statusFilter, setStatusFilter] = useState(ALL);
  const [weekStart, setWeekStart] = useState(() => { const t = ymdInTz(new Date(), tz); return addDaysYmd(t, 1 - isoWeekday(t)); });
  const [open, setOpen] = useState<null | { mode: "new" } | { mode: "reschedule"; id: string; therapistId: string }>(null);
  const cancel = useServerFn(cancelSession);

  const { data } = useQuery({
    queryKey: ["admin-sessions", org.id],
    queryFn: async () => {
      const [ss, th, links, m] = await Promise.all([
        supabase.from("sessions").select("*").eq("org_id", org.id).order("starts_at", { ascending: false }).limit(1000),
        supabase.from("therapists").select("id, display_name, is_mock, active").eq("org_id", org.id).order("display_name"),
        supabase.from("therapist_links").select("therapist_id, meeting_url").eq("org_id", org.id),
        supabase.from("org_members").select("user_id").eq("org_id", org.id),
      ]);
      const ids = (m.data ?? []).map((x) => x.user_id);
      const { data: people } = ids.length ? await supabase.from("profiles").select("id, email, first_name, last_name").in("id", ids) : { data: [] };
      const { data: ledger } = await supabase.from("session_credit_ledger").select("user_id, delta").eq("org_id", org.id);
      const bal = new Map<string, number>();
      (ledger ?? []).forEach((l) => bal.set(l.user_id, (bal.get(l.user_id) ?? 0) + l.delta));
      return {
        sessions: ss.data ?? [], therapists: th.data ?? [], balances: bal, linked: new Set((links.data ?? []).filter((l) => l.meeting_url).map((l) => l.therapist_id)),
        people: (people ?? []).map((p) => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email, email: p.email })),
      };
    },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["admin-sessions"] }); qc.invalidateQueries({ queryKey: ["slots"] }); };
  const person = (id: string | null) => data?.people.find((p) => p.id === id)?.name ?? "Unmatched contact";
  const th = (id: string | null) => data?.therapists.find((t) => t.id === id);
  const missingLink = (s: { join_url: string | null; therapist_id: string | null; status: string; starts_at: string }) => ["booked", "confirmed"].includes(s.status) && new Date(s.starts_at) > new Date() && !s.join_url && !(s.therapist_id && data?.linked.has(s.therapist_id));
  const sessions = (data?.sessions ?? []).filter((s) => (therapist === ALL || s.therapist_id === therapist) && (statusFilter === ALL || (statusFilter === "missing_link" ? missingLink(s) : s.status === statusFilter)));
  const when = (iso: string) => formatInTz(iso, tz, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  async function setStatus(id: string, status: "completed" | "no_show") {
    const { error } = await supabase.from("sessions").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast.error(error.message.includes("LOCKED") ? "This session is in a paid period. Reopen the period in Payroll first." : error.message); return; }
    toast.success("Updated");
    refresh();
  }
  async function reverse(id: string) {
    const note = window.prompt("Reverse this no-show and return the client's session. Reason (logged):", "");
    if (note === null) return;
    const { error } = await supabase.rpc("reverse_no_show", { _session: id, _note: note });
    if (error) { toast.error(error.message.includes("LOCKED") ? "This session is in a paid period. Reopen the period in Payroll first." : error.message); return; }
    toast.success("No-show reversed and session returned");
    refresh();
  }
  async function doCancel(id: string) {
    const refund = window.confirm("Cancel this session.\n\nOK = return the client's session\nCancel = choose no refund next");
    if (!refund && !window.confirm("Cancel the session WITHOUT returning the client's session?")) return;
    const r = await cancel({ data: { sessionId: id, asAdmin: true, refund } });
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.data.refunded ? "Cancelled and refunded" : "Cancelled");
    refresh();
  }
  async function deleteTest() {
    if (!window.confirm("Delete all test sessions and test balances? This can't be undone.")) return;
    const { data: n, error } = await supabase.rpc("delete_test_data", { _org: org.id });
    if (error) { toast.error(error.message); return; }
    toast.success(`Deleted ${n ?? 0} test sessions`);
    refresh();
  }

  const Row = ({ s }: { s: (typeof sessions)[number] }) => {
    const t = th(s.therapist_id);
    const active = ["booked", "confirmed"].includes(s.status);
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
        <div className="min-w-0">
          <p className="font-semibold">{when(s.starts_at)} <span className="font-normal text-muted-foreground">· {STATUS[s.status]}</span> {s.is_test && <TestBadge />} {s.paid_payment_id && <span className="text-xs text-success">Paid</span>} {missingLink(s) && <span className="rounded bg-cta/10 px-1.5 py-0.5 text-xs font-semibold text-cta">Missing join link</span>}</p>
          <p className="flex items-center gap-1.5 text-muted-foreground">{person(s.member_user_id)} · {t?.display_name ?? "Unassigned"} {t?.is_mock && <TestBadge />} · {s.provider === "ghl" ? "GHL" : "Portal calendar"}</p>
        </div>
        {!s.paid_payment_id && (
          <div className="flex flex-wrap gap-1">
            {active && s.therapist_id && <Button size="sm" variant="outline" onClick={() => setOpen({ mode: "reschedule", id: s.id, therapistId: s.therapist_id ?? "" })}>Reschedule</Button>}
            {s.status !== "completed" && <Button size="sm" variant="outline" onClick={() => setStatus(s.id, "completed")}>Completed</Button>}
            {s.status !== "no_show" && s.status !== "cancelled" && <Button size="sm" variant="outline" onClick={() => setStatus(s.id, "no_show")}>No-show</Button>}
            {s.status === "no_show" && <Button size="sm" variant="outline" onClick={() => reverse(s.id)}>Reverse no-show</Button>}
            {active && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => doCancel(s.id)}>Cancel</Button>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Sessions</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={deleteTest}>Delete test data</Button>
          <Button onClick={() => setOpen({ mode: "new" })}>Book for a client</Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Times in your time zone ({tz.replace(/_/g, " ")}). Scheduling details only, never store session notes here.</p>

      {open && data && <BookPanel key={JSON.stringify(open)} open={open} data={data} onClose={() => setOpen(null)} onDone={() => { setOpen(null); refresh(); }} />}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Select value={therapist} onValueChange={setTherapist}>
          <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All therapists</SelectItem>
            {data?.therapists.map((t) => <SelectItem key={t.id} value={t.id}>{t.display_name}{t.is_mock ? " (TEST)" : ""}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {Object.entries(STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v === "No-show" ? "No-shows" : v}</SelectItem>)}
            <SelectItem value="missing_link">Missing join link</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Tabs defaultValue="week" className="mt-4">
        <TabsList className="h-auto flex-wrap"><TabsTrigger value="week">Week</TabsTrigger><TabsTrigger value="list">List</TabsTrigger><TabsTrigger value="schedule">To schedule</TabsTrigger><TabsTrigger value="credits">Sessions left</TabsTrigger><TabsTrigger value="noshows">No-shows</TabsTrigger><TabsTrigger value="pricing">Pricing</TabsTrigger><TabsTrigger value="waitlist">Waiting list</TabsTrigger></TabsList>
        <TabsContent value="week">
          <div className="mb-3 flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setWeekStart(addDaysYmd(weekStart, -7))}>‹</Button>
            <span className="text-sm font-semibold">Week of {formatInTz(zonedToUtc(weekStart, "12:00", tz), tz, { month: "short", day: "numeric", year: "numeric" })}</span>
            <Button size="sm" variant="outline" onClick={() => setWeekStart(addDaysYmd(weekStart, 7))}>›</Button>
          </div>
          <div className="grid gap-2 md:grid-cols-7">
            {Array.from({ length: 7 }, (_, i) => addDaysYmd(weekStart, i)).map((d) => {
              const list = sessions.filter((s) => ymdInTz(new Date(s.starts_at), tz) === d).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
              return (
                <div key={d} className="min-h-24 rounded-xl border bg-card p-2">
                  <p className="text-xs font-semibold text-muted-foreground">{formatInTz(zonedToUtc(d, "12:00", tz), tz, { weekday: "short", day: "numeric" })}</p>
                  <div className="mt-1 space-y-1">
                    {list.map((s) => (
                      <div key={s.id} className={`rounded-md px-2 py-1 text-xs ${s.status === "cancelled" ? "bg-muted text-muted-foreground line-through" : "bg-row-active"}`}>
                        <p className="font-semibold">{formatInTz(s.starts_at, tz, { hour: "numeric", minute: "2-digit" })} {s.is_test && <TestBadge />}</p>
                        <p className="truncate">{person(s.member_user_id)}</p>
                        <p className="truncate text-muted-foreground">{th(s.therapist_id)?.display_name}</p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </TabsContent>
        <TabsContent value="list">
          <div className="divide-y rounded-xl border bg-card">
            {sessions.length === 0 && <p className="p-4 text-sm text-muted-foreground">No sessions.</p>}
            {sessions.map((s) => <Row key={s.id} s={s} />)}
          </div>
        </TabsContent>
        <TabsContent value="schedule">{data && <ToSchedule people={data.people} />}</TabsContent>
        <TabsContent value="credits">{data && <Credits data={data} onDone={refresh} />}</TabsContent>
        <TabsContent value="noshows">{data && <NoShowReport people={data.people} therapists={data.therapists} />}</TabsContent>
        <TabsContent value="pricing"><PricingSettings /></TabsContent><TabsContent value="waitlist"><WaitlistQueue /></TabsContent>
      </Tabs>
    </div>
  );
}

type Data = { therapists: { id: string; display_name: string; is_mock: boolean; active: boolean }[]; people: { id: string; name: string; email: string }[]; balances: Map<string, number> };

function BookPanel({ open, data, onClose, onDone }: { open: { mode: "new" } | { mode: "reschedule"; id: string; therapistId: string }; data: Data; onClose: () => void; onDone: () => void }) {
  const book = useServerFn(bookSession);
  const resched = useServerFn(rescheduleSession);
  const [client, setClient] = useState("");
  const [search, setSearch] = useState("");
  const [therapist, setTherapist] = useState(open.mode === "reschedule" ? open.therapistId : "");
  const [slot, setSlot] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const types = useQuery({ queryKey: ["admin-types", therapist], enabled: !!therapist && open.mode === "new", queryFn: async () => (await supabase.from("therapist_session_types").select("id, name, minutes, booking_mode, is_standard").eq("therapist_id", therapist).eq("active", true).eq("booking_mode", "self_serve").order("sort")).data ?? [] });
  const [useCredit, setUseCredit] = useState(true);
  const [busy, setBusy] = useState(false);
  const matches = useMemo(() => data.people.filter((p) => !search || `${p.name} ${p.email}`.toLowerCase().includes(search.toLowerCase())).slice(0, 8), [data.people, search]);

  async function submit() {
    if (!slot) return;
    setBusy(true);
    const r = open.mode === "reschedule"
      ? await resched({ data: { sessionId: open.id, startsAt: slot, asAdmin: true } })
      : await book({ data: { therapistId: therapist, sessionTypeId: typeId, startsAt: slot, forUserId: client, useCredit } });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(open.mode === "reschedule" ? "Rescheduled" : "Booked");
    onDone();
  }

  return (
    <div className="mt-6 space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">{open.mode === "reschedule" ? "Reschedule session" : "Book for a client"}</h2><Button size="sm" variant="ghost" onClick={onClose}>Close</Button></div>
      {open.mode === "new" && (
        <>
          <div className="space-y-1">
            <Label>Client</Label>
            <Input placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="flex flex-wrap gap-2 pt-1">
              {matches.map((p) => (
                <Button key={p.id} size="sm" variant={client === p.id ? "default" : "outline"} onClick={() => setClient(p.id)}>{p.name} · {data.balances.get(p.id) ?? 0} cr</Button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label>Therapist</Label>
            <div className="flex flex-wrap gap-2">
              {data.therapists.filter((t) => t.active).map((t) => <Button key={t.id} size="sm" variant={therapist === t.id ? "default" : "outline"} onClick={() => { setTherapist(t.id); setTypeId(null); setSlot(null); }}>{t.display_name}{t.is_mock ? " (TEST)" : ""}</Button>)}
            </div>
          </div>
          {therapist && (types.data ?? []).length > 1 && <div className="space-y-1"><Label>Session type</Label><div className="flex flex-wrap gap-2">{(types.data ?? []).map((ty) => <Button key={ty.id} size="sm" variant={(typeId ?? (types.data ?? []).find((x) => x.is_standard)?.id) === ty.id ? "default" : "outline"} onClick={() => { setTypeId(ty.id); setSlot(null); }}>{ty.name} ({ty.minutes} min)</Button>)}</div><p className="text-xs text-muted-foreground">Team-scheduled types are booked from the To schedule tab.</p></div>}
          <label className="flex items-center gap-2 text-sm"><Switch checked={useCredit} onCheckedChange={setUseCredit} /> Use one of the client's sessions</label>
        </>
      )}
      {therapist && <SlotPicker therapistId={therapist} sessionTypeId={typeId} asAdmin onPick={setSlot} />}
      <Button disabled={!slot || busy || (open.mode === "new" && !client)} onClick={submit}>{busy ? "Saving…" : open.mode === "reschedule" ? "Move session" : "Book session"}</Button>
    </div>
  );
}

function Credits({ data, onDone }: { data: Data; onDone: () => void }) {
  const { org } = useOrg();
  const [client, setClient] = useState("");
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("");
  async function save() {
    const d = Math.trunc(Number(delta));
    if (!client || !d || !reason.trim()) { toast.error("Pick a client, an amount and a reason"); return; }
    const { error } = await supabase.rpc("admin_adjust_credits", { _user: client, _delta: d, _reason: reason.trim() });
    if (error) { toast.error(error.message); return; }
    toast.success("Sessions updated");
    setReason("");
    onDone();
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <div className="space-y-1"><Label>Client</Label>
          <Select value={client} onValueChange={setClient}>
            <SelectTrigger className="w-64"><SelectValue placeholder="Choose a client" /></SelectTrigger>
            <SelectContent>{data.people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1"><Label>Sessions (+/−, whole)</Label><Input type="number" step={1} className="w-24" value={delta} onChange={(e) => setDelta(e.target.value)} /></div>
        <div className="flex-1 space-y-1"><Label>Reason</Label><Input value={reason} placeholder="e.g. goodwill session" onChange={(e) => setReason(e.target.value)} /></div>
        <Button onClick={save}>Apply</Button>
      </div>
      <div className="divide-y rounded-xl border bg-card">
        {data.people.filter((p) => data.balances.get(p.id)).map((p) => (
          <div key={p.id} className="flex justify-between p-3 text-sm"><span>{p.name}</span><span className="font-semibold">{creditsLabel(data.balances.get(p.id) ?? 0)}</span></div>
        ))}
      </div>
    </div>
  );
}
