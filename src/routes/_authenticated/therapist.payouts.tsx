import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { money, periodContaining, shiftPeriod } from "@/lib/payroll";
import { formatInTz } from "@/lib/scheduling/time";
import { DEFAULT_PAYROLL } from "@/components/portal/PeriodPicker";
import { STATUS_LABEL, usePartnerSessions } from "@/components/partner/partner-data";
import { usePartner } from "@/components/partner/partner-context";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/therapist/payouts")({
  head: () => ({ meta: [{ title: "Payouts | HBT Therapist" }, { name: "description", content: "Your bi-weekly payout periods." }, { property: "og:title", content: "Payouts | HBT Therapist" }, { property: "og:description", content: "Your bi-weekly payout periods." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Payouts,
});

function Payouts() {
  const p = usePartner();
  const [offset, setOffset] = useState(0);
  const { data: payments } = useQuery({
    queryKey: ["partner-payments", p.therapistId],
    queryFn: async () => (await supabase.from("payroll_payments").select("period_start, period_end, paid_on, therapist_amount_cents").eq("therapist_id", p.therapistId).order("period_start", { ascending: false })).data ?? [],
  });
  const s = DEFAULT_PAYROLL;
  const period = shiftPeriod(periodContaining(s.period_anchor, s.period_days, s.timezone), s.period_days, offset, s.timezone);
  const { data } = usePartnerSessions(period.from, period.to, "partner_payouts");
  const sessions = data ?? [];
  const payable = sessions.filter((x) => x.status === "completed");
  const total = payable.reduce((a, x) => a + (x.therapist_amount_cents ?? 0), 0);
  const paid = payable.filter((x) => x.paid).reduce((a, x) => a + (x.therapist_amount_cents ?? 0), 0);

  return (
    <div>
      <h1 className="text-3xl font-semibold">Payouts</h1>
      <p className="mt-1 text-sm text-muted-foreground">Your share of each completed session, paid every two weeks.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => setOffset(offset - 1)}>Previous</Button>
        <span className="text-sm font-semibold">{period.start} – {period.end}</span>
        <Button size="sm" variant="outline" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>Next</Button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-4">
        <Stat label="Completed" value={String(payable.length)} />
        <Stat label="No-shows" value={String(sessions.filter((x) => x.status === "no_show").length)} />
        <Stat label="Your payout" value={money(total)} />
        <Stat label="Paid" value={`${money(paid)}${total - paid > 0 ? ` · ${money(total - paid)} unpaid` : ""}`} />
      </div>
      <div className="mt-4 divide-y rounded-xl border bg-card">
        {sessions.length ? sessions.map((x) => (
          <div key={x.id} className="flex justify-between gap-2 p-3 text-sm">
            <span>{formatInTz(x.starts_at, p.timezone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · {x.client_name ?? "Client"} · {STATUS_LABEL[x.status]}</span>
            <span className="font-semibold">{x.status === "completed" ? `${money(x.therapist_amount_cents ?? 0)} · ${x.paid ? "paid" : "unpaid"}` : "-"}</span>
          </div>
        )) : <p className="p-3 text-sm text-muted-foreground">No sessions in this period.</p>}
      </div>
      <h2 className="mt-8 text-xl font-semibold">Payment history</h2>
      <div className="mt-2 divide-y rounded-xl border bg-card">
        {(payments ?? []).map((x) => <div key={x.period_start + x.paid_on} className="flex justify-between p-3 text-sm"><span>{x.period_start} – {x.period_end} · paid {x.paid_on}</span><span className="font-semibold">{money(x.therapist_amount_cents)}</span></div>)}
        {!payments?.length && <p className="p-3 text-sm text-muted-foreground">No payments yet.</p>}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p><p className="font-display text-2xl">{value}</p></div>;
}
