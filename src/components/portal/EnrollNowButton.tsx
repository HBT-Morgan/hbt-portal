import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createCheckout } from "@/lib/stripe/checkout.functions";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDollars, type ProgramPlanKey, type programPlans } from "@/lib/programs";

export function EnrollNowButton({ slug, className, plans = [] }: { slug: string; className?: string; plans?: ReturnType<typeof programPlans> }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const checkout = useServerFn(createCheckout);
  async function go(plan: ProgramPlanKey = "full") {
    setBusy(true);
    try {
      const r = await checkout({ data: { kind: "program", slug, plan, returnPath: window.location.pathname } });
      window.location.assign(r.url);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Checkout is unavailable right now"); setBusy(false); }
  }
  return (
    <>
      <button type="button" onClick={() => (plans.length > 1 ? setOpen(true) : go())} disabled={busy} className={className} data-enroll={slug}>{busy ? "Opening checkout…" : "Enroll now"}</button>
      {plans.length > 1 && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle className="font-display">How would you like to pay?</DialogTitle></DialogHeader>
            <div className="flex flex-col gap-2">
              {plans.map((p) => (
                <button key={p.key} type="button" disabled={busy} onClick={() => go(p.key)} className="flex items-center justify-between rounded-xl border border-border px-4 py-3 text-left text-sm hover:bg-row-hover">
                  <span className="font-bold">{p.label}</span>
                  <span>{p.installments > 1 ? `${p.installments} × ${formatDollars(p.amount)}` : formatDollars(p.amount)}</span>
                </button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
