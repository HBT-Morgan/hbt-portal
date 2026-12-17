import { createFileRoute } from "@tanstack/react-router";
import { useAudit, useAuditView } from "@/lib/security-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { downloadCsv, isPayable, money, summarize } from "@/lib/payroll";
import { formatInTz } from "@/lib/scheduling/time";
import { TestBadge } from "@/components/portal/Events";
import { fmt, usePayrollSettings, usePeriod } from "@/components/portal/PeriodPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export const Route = createFileRoute("/_authenticated/_portal/admin/payroll")({
  head: () => ({ meta: [{ title: "Payroll | Admin" }, { name: "description", content: "Bi-weekly therapist payroll." }, { property: "og:title", content: "Payroll | Admin" }, { property: "og:description", content: "Bi-weekly therapist payroll." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: PayrollAdmin,
});

const STATUS: Record<string, string> = { booked: "Booked", confirmed: "Confirmed", completed: "Completed", no_show: "No-show", cancelled: "Cancelled" };

function PayrollAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const settingsQ = usePayrollSettings(org.id);
  const audit = useAudit();
  useAuditView("view.payroll", "payroll");
  const settings = settingsQ.data;
  const { period, picker } = usePeriod(settings);
  const [excludeTest, setExcludeTest] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const tz = settings?.timezone ?? "America/New_York";

  const { data } = useQuery({
    queryKey: ["payroll", org.id, period?.start, period?.end],
    enabled: !!period,
    queryFn: async () => {
      const [ss, th, pay] = await Promise.all([
        supabase.from("sessions").select("id, therapist_id, member_user_id, session_type_id, therapist_session_type_id, schedule_task_id, ends_at, status, starts_at, session_price_cents, therapist_amount_cents, hbt_amount_cents, paid_payment_id, is_test")
          .eq("org_id", org.id).gte("starts_at", period!.from.toISOString()).lt("starts_at", period!.to.toISOString()).order("starts_at"),
        supabase.from("therapists").select("id, display_name, is_mock, session_minutes").eq("org_id", org.id).order("display_name"),
        supabase.from("payroll_payments").select("*").eq("org_id", org.id).eq("period_start", period!.start).eq("period_end", period!.end),
      ]);
      const ids = [...new Set((ss.data ?? []).map((s) => s.member_user_id).filter(Boolean))] as string[];
      const [{ data: people }, { data: types }] = await Promise.all([
        ids.length ? supabase.from("profiles").select("id, first_name, last_name, email").in("id", ids) : Promise.resolve({ data: [] as { id: string; first_name: string | null; last_name: string | null; email: string }[] }),
        supabase.from("session_types").select("id, name").eq("org_id", org.id),
      ]);
      const { data: ttypes } = await supabase.from("therapist_session_types").select("id, name, minutes").eq("org_id", org.id);
      return {
        sessions: ss.data ?? [], therapists: th.data ?? [], payments: pay.data ?? [],
        people: new Map((people ?? []).map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email])),
        types: new Map((types ?? []).map((t) => [t.id, t.name])),
        ttypes: new Map((ttypes ?? []).map((t) => [t.id, t])),
      };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["payroll"] });
  const payNoShows = !!settings?.pay_no_shows;

  const rows = (data?.therapists ?? [])
    .filter((t) => !(excludeTest && t.is_mock))
    .map((t) => {
      const list = (data?.sessions ?? []).filter((s) => s.therapist_id === t.id && !(excludeTest && s.is_test));
      return { t, list, sum: summarize(list, payNoShows), payment: data?.payments.find((p) => p.therapist_id === t.id) };
    })
    .filter((r) => r.list.length || r.payment);
  const total = summarize(rows.flatMap((r) => r.list), payNoShows);

  async function markPaid(therapistId: string) {
    if (!period) return;
    const ref = window.prompt("Optional payment reference (e.g. transfer ID):", "") ?? null;
    if (ref === null) return;
    const { error } = await supabase.rpc("mark_period_paid", {
      _therapist: therapistId, _from: period.from.toISOString(), _to: period.to.toISOString(), _period_start: period.start, _period_end: period.end,
      _paid_on: new Date().toISOString().slice(0, 10), _reference: ref,
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Marked as paid. Those sessions are now locked.");
    refresh();
  }
  async function reopen(paymentId: string) {
    if (!window.confirm("Reopen this period? Its sessions become editable again.")) return;
    const { error } = await supabase.rpc("reopen_payroll_payment", { _payment: paymentId });
    if (error) { toast.error(error.message); return; }
    toast.success("Period reopened");
    refresh();
  }

  function exportSummary() {
    if (!period) return;
    audit({ action: "export.csv", recordType: "payroll_summary", rows: rows.length });
    downloadCsv(`hbt-payroll-${period.start}_${period.end}.csv`, [
      ["Therapist", "Test", "Completed", "No-shows", "Cancelled", "Gross revenue", "Therapist payout", "HBT share", "Paid on", "Reference"],
      ...rows.map((r) => [r.t.display_name, r.t.is_mock ? "yes" : "", r.sum.completed, r.sum.noShows, r.sum.cancelled, (r.sum.gross / 100).toFixed(2), (r.sum.payout / 100).toFixed(2), (r.sum.hbt / 100).toFixed(2), r.payment?.paid_on ?? "", r.payment?.reference ?? ""]),
      ["Total", "", total.completed, total.noShows, total.cancelled, (total.gross / 100).toFixed(2), (total.payout / 100).toFixed(2), (total.hbt / 100).toFixed(2), "", ""],
    ]);
  }
  function exportDetail(list: (typeof rows)[number]["list"], name: string) {
    if (!period || !data) return;
    audit({ action: "export.csv", recordType: "payroll_detail", rows: list.length });
    downloadCsv(`hbt-payroll-${name.replace(/\W+/g, "-").toLowerCase()}-${period.start}_${period.end}.csv`, [
      ["Date", "Client", "Type", "Status", "Price", "Payout", "HBT share", "Paid", "Test"],
      ...list.map((s) => {
        const pay = isPayable(s.status, payNoShows);
        return [formatInTz(s.starts_at, tz, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }), (s.member_user_id && data.people.get(s.member_user_id)) || "", typeLabel(s, data) || "", STATUS[s.status] ?? s.status,
          pay ? ((s.session_price_cents ?? 0) / 100).toFixed(2) : "0.00", pay ? ((s.therapist_amount_cents ?? 0) / 100).toFixed(2) : "0.00", pay ? ((s.hbt_amount_cents ?? 0) / 100).toFixed(2) : "0.00", s.paid_payment_id ? "yes" : "", s.is_test ? "yes" : ""];
      }),
    ]);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Payroll</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowSettings(!showSettings)}>Settings</Button>
          <Button onClick={exportSummary} disabled={!rows.length}>Export CSV</Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Paid per completed session, every two weeks. Each session keeps the price and split from the moment it was completed.</p>
      {showSettings && settings && <Settings s={settings} onDone={() => { setShowSettings(false); settingsQ.refetch(); refresh(); }} />}

      <div className="mt-6">{picker}</div>
      <label className="mt-3 flex items-center gap-2 text-sm"><Switch checked={excludeTest} onCheckedChange={setExcludeTest} /> Exclude test data</label>
      <p className="mt-1 text-xs text-muted-foreground">No-shows are {payNoShows ? "paid" : "not paid"} (change in Settings).</p>

      <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr><th className="p-3">Therapist</th><th className="p-3 text-right">Completed</th><th className="p-3 text-right">No-shows</th><th className="p-3 text-right">Cancelled</th><th className="p-3 text-right">Gross</th><th className="p-3 text-right">Therapist payout</th><th className="p-3 text-right">HBT share</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && <tr><td colSpan={8} className="p-4 text-muted-foreground">No sessions in this period.</td></tr>}
            {rows.map((r) => (
              <>
                <tr key={r.t.id} className="cursor-pointer hover:bg-row-hover" onClick={() => setOpen(open === r.t.id ? null : r.t.id)}>
                  <td className="p-3 font-semibold"><span className="flex items-center gap-2">{open === r.t.id ? "▾" : "▸"} {r.t.display_name} <span className="font-normal text-muted-foreground">({r.t.session_minutes} min sessions)</span> {r.t.is_mock && <TestBadge />}</span></td>
                  <td className="p-3 text-right">{r.sum.completed}</td><td className="p-3 text-right">{r.sum.noShows}</td><td className="p-3 text-right">{r.sum.cancelled}</td>
                  <td className="p-3 text-right">{money(r.sum.gross)}</td><td className="p-3 text-right font-semibold">{money(r.sum.payout)}</td><td className="p-3 text-right">{money(r.sum.hbt)}</td>
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    {r.payment ? (
                      <span className="flex items-center gap-2"><span className="text-success">Paid {fmt(r.payment.paid_on)}{r.payment.reference ? ` · ${r.payment.reference}` : ""}</span><Button size="sm" variant="ghost" onClick={() => reopen(r.payment!.id)}>Reopen</Button></span>
                    ) : r.sum.unpaid > 0 ? <Button size="sm" onClick={() => markPaid(r.t.id)}>Mark paid</Button> : <span className="text-muted-foreground">-</span>}
                  </td>
                </tr>
                {open === r.t.id && (
                  <tr key={r.t.id + "-d"}>
                    <td colSpan={8} className="bg-background p-3">
                      <div className="mb-2 flex justify-end"><Button size="sm" variant="outline" onClick={() => exportDetail(r.list, r.t.display_name)}>Export sessions CSV</Button></div>
                      <table className="w-full text-xs">
                        <thead className="text-left text-muted-foreground"><tr><th className="p-2">Date</th><th className="p-2">Client</th><th className="p-2">Type</th><th className="p-2">Status</th><th className="p-2 text-right">Price</th><th className="p-2 text-right">Payout</th><th className="p-2"></th></tr></thead>
                        <tbody className="divide-y">
                          {r.list.map((s) => {
                            const pay = isPayable(s.status, payNoShows);
                            return (
                              <tr key={s.id}>
                                <td className="p-2">{formatInTz(s.starts_at, tz, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                                <td className="p-2">{(s.member_user_id && data?.people.get(s.member_user_id)) || "-"}</td>
                                <td className="p-2">{(data && typeLabel(s, data)) || "-"}</td>
                                <td className="p-2">{STATUS[s.status]}</td>
                                <td className="p-2 text-right">{pay ? money(s.session_price_cents ?? 0) : "-"}</td>
                                <td className="p-2 text-right">{pay ? money(s.therapist_amount_cents ?? 0) : "-"}</td>
                                <td className="p-2">{s.is_test && <TestBadge />} {s.paid_payment_id && <span className="text-success">Paid</span>}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="border-t font-semibold">
              <tr><td className="p-3">Total</td><td className="p-3 text-right">{total.completed}</td><td className="p-3 text-right">{total.noShows}</td><td className="p-3 text-right">{total.cancelled}</td><td className="p-3 text-right">{money(total.gross)}</td><td className="p-3 text-right">{money(total.payout)}</td><td className="p-3 text-right">{money(total.hbt)}</td><td /></tr>
            </tfoot>
          )}
        </table>
      </div>
      <SessionPrice />
    </div>
  );
}

function Settings({ s, onDone }: { s: { period_anchor: string; period_days: number; timezone: string; pay_no_shows: boolean; default_therapist_pct: number }; onDone: () => void }) {
  const { org } = useOrg();
  const [f, setF] = useState({ period_anchor: s.period_anchor, pay_no_shows: s.pay_no_shows, default_therapist_pct: String(s.default_therapist_pct) });
  async function save() {
    const { error } = await supabase.from("payroll_settings").upsert({ org_id: org.id, period_anchor: f.period_anchor, pay_no_shows: f.pay_no_shows, default_therapist_pct: Number(f.default_therapist_pct), updated_at: new Date().toISOString() });
    if (error) { toast.error(error.message); return; }
    toast.success("Payroll settings saved");
    onDone();
  }
  return (
    <div className="mt-4 flex flex-wrap items-end gap-4 rounded-xl border bg-card p-4">
      <div className="space-y-1"><Label>Pay periods start on</Label><Input type="date" className="w-44" value={f.period_anchor} onChange={(e) => setF({ ...f, period_anchor: e.target.value })} /></div>
      <div className="space-y-1"><Label>Default therapist %</Label><Input type="number" step="0.01" className="w-28" value={f.default_therapist_pct} onChange={(e) => setF({ ...f, default_therapist_pct: e.target.value })} /></div>
      <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={f.pay_no_shows} onCheckedChange={(pay_no_shows) => setF({ ...f, pay_no_shows })} /> Pay no-shows</label>
      <p className="w-full text-xs text-muted-foreground">Periods are {s.period_days} days, {s.timezone.replace(/_/g, " ")}.</p>
      <Button onClick={save}>Save</Button>
    </div>
  );
}

function SessionPrice() {
  return (
    <div className="mt-8 rounded-xl border bg-card p-4 text-sm">
      <p className="font-semibold">Session price</p>
      <p className="mt-1 text-muted-foreground">Payroll uses the price the client actually paid for each session (single or bundle). Set prices per therapist under Admin → Therapists.</p>
    </div>
  );
}

/** "Intensive (360 min, appointment of 90 min)" or "Standard session (90 min)". */
function typeLabel(s: { therapist_session_type_id: string | null; session_type_id: string | null; schedule_task_id: string | null; starts_at: string; ends_at: string | null }, data: { types: Map<string, string>; ttypes: Map<string, { name: string; minutes: number }> }) {
  const t = s.therapist_session_type_id ? data.ttypes.get(s.therapist_session_type_id) : undefined;
  const mins = s.ends_at ? Math.round((new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 60e3) : null;
  if (t) return s.schedule_task_id && mins && mins !== t.minutes ? `${t.name} (${t.minutes} min, ${mins}-min appointment)` : `${t.name} (${t.minutes} min)`;
  return (s.session_type_id && data.types.get(s.session_type_id)) || "";
}
