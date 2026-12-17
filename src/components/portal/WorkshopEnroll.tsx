import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { dollars } from "@/lib/credits";
import { workshopPlans, type WorkshopPlanKey } from "@/lib/stripe/pricing";
import { createCheckout } from "@/lib/stripe/checkout.functions";
import { datePickable, formatWorkshopDate, type WorkshopDate } from "@/components/portal/WorkshopCallout";
import type { WorkshopFormats } from "@/lib/workshops";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Stripe checkout for the Live Couples Workshop. Hidden ("Enrollment opens soon") until a price is configured. */
type Ev = { id: string; formats: string | null; program_only: boolean | null; price_full_cents: number | null; installment_2_cents: number | null; installment_3_cents: number | null; installment_interval_days: number | null };
export function WorkshopEnroll({ ev, dates, onQuestions }: { ev: Ev; dates: WorkshopDate[]; onQuestions: () => void }) {
  const eventId = ev.id;
  const formats = (ev.formats ?? "both") as WorkshopFormats;
  const modes = (["in_person", "virtual"] as const).filter((m) => formats === "both" || formats === m);
  const plans = ev.program_only ? [] : workshopPlans({ ...ev, installment_interval_days: ev.installment_interval_days ?? 30 });
  const [attendance, setAttendance] = useState<"in_person" | "virtual">(modes[0] ?? "in_person");
  const open = dates.filter((d) => datePickable(formats, d, attendance));
  const [dateId, setDateId] = useState<string>("");
  const [plan, setPlan] = useState<WorkshopPlanKey>("full");
  const [busy, setBusy] = useState(false);
  const checkout = useServerFn(createCheckout);
  const chosenDate = open.some((d) => d.id === dateId) ? dateId : open[0]?.id || "";

  if (!plans.length || !open.length) {
    return <div className="mt-7"><p className="font-display text-3xl">Enrollment opens soon</p><p className="mt-1 text-sm text-muted-foreground">Have questions in the meantime? Our team is happy to talk.</p><Button variant="outline" className="mt-4" onClick={onQuestions}>Book a free call →</Button></div>;
  }
  async function go() {
    setBusy(true);
    try {
      const r = await checkout({ data: { kind: "workshop", eventId, eventDateId: chosenDate, attendance, plan, returnPath: "/workshop" } });
      window.location.assign(r.url);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Checkout is unavailable right now"); setBusy(false); }
  }
  const full = plans[0]!;
  return (
    <div className="mt-7 space-y-5" data-workshop-enroll>
      <p className="font-display text-3xl">{dollars(full.amount)} <span className="font-sans text-sm text-muted-foreground">per couple{plans.length > 1 ? " · or payment plans" : ""}</span></p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="ws-date">Weekend</Label><Select value={chosenDate} onValueChange={setDateId}><SelectTrigger id="ws-date"><SelectValue /></SelectTrigger><SelectContent>{open.map((d) => <SelectItem key={d.id} value={d.id}>{formatWorkshopDate(d)}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label htmlFor="ws-mode">Attend</Label><Select value={attendance} onValueChange={(v) => setAttendance(v as "in_person" | "virtual")}><SelectTrigger id="ws-mode"><SelectValue /></SelectTrigger><SelectContent>{modes.map((m) => <SelectItem key={m} value={m}>{m === "in_person" ? "In person" : "Virtual (Zoom)"}</SelectItem>)}</SelectContent></Select></div>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-3"><legend className="mb-1 text-sm font-medium">Payment</legend>
        {plans.map((p) => <label key={p.key} className={`cursor-pointer rounded-lg border p-3 text-sm ${plan === p.key ? "border-primary bg-accent" : ""}`}><input type="radio" name="ws-plan" className="sr-only" checked={plan === p.key} onChange={() => setPlan(p.key)} /><span className="block font-semibold">{p.label}</span><span className="text-muted-foreground">{p.installments > 1 ? `${p.installments} × ${dollars(p.amount)} every ${ev.installment_interval_days ?? 30} days` : dollars(p.amount)}</span></label>)}
      </fieldset>
      <div className="flex flex-wrap gap-3"><Button className="bg-cta text-on-dark hover:bg-cta-hover" onClick={go} disabled={busy || !chosenDate}>{busy ? "Opening secure checkout…" : "Enroll in the Workshop →"}</Button><Button variant="outline" onClick={onQuestions}>Have questions? Book a free call →</Button></div>
    </div>
  );
}
