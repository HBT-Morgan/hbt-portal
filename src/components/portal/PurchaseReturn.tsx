import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type State = { phase: "confirming" } | { phase: "done"; description: string } | { phase: "slow" } | { phase: "failed" };

/**
 * Handles ?purchased=1 / ?canceled=1 on return from Stripe Checkout. Never trusts the URL:
 * polls the member's own purchase row (RLS) for up to 20 s until the webhook marks it paid.
 */
export function PurchaseReturn() {
  const qc = useQueryClient();
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("purchase");
    const purchased = url.searchParams.get("purchased") === "1";
    const canceled = url.searchParams.get("canceled") === "1";
    if (!purchased && !canceled) return;
    for (const k of ["purchase", "purchased", "canceled"]) url.searchParams.delete(k);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (canceled) { toast.message("Checkout canceled, you weren't charged."); return; }
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) return;
    setState({ phase: "confirming" });
    let stop = false;
    const started = Date.now();
    (async function poll() {
      while (!stop && Date.now() - started < 20_000) {
        const { data } = await supabase.from("purchases").select("status, description").eq("id", id).maybeSingle();
        if (data?.status === "paid") {
          setState({ phase: "done", description: data.description });
          void qc.invalidateQueries();
          return;
        }
        if (data?.status === "failed") { setState({ phase: "failed" }); return; }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (!stop) setState({ phase: "slow" });
    })();
    return () => { stop = true; };
  }, [qc]);

  if (!state) return null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o && state.phase !== "confirming") setState(null); }}>
      <DialogContent className="max-w-sm text-center" data-purchase-return={state.phase}>
        <DialogHeader className="items-center">
          {state.phase === "confirming" ? <Loader2 className="h-8 w-8 animate-spin text-primary motion-reduce:animate-none" aria-hidden /> : state.phase === "done" ? <CheckCircle2 className="h-8 w-8 text-success" aria-hidden /> : null}
          <DialogTitle>{state.phase === "confirming" ? "Confirming your payment…" : state.phase === "done" ? "You're all set" : state.phase === "failed" ? "Payment didn't go through" : "Still confirming"}</DialogTitle>
          <DialogDescription aria-live="polite">
            {state.phase === "confirming" && "This usually takes a few seconds."}
            {state.phase === "done" && `${state.description} is ready. A receipt is on its way to your email.`}
            {state.phase === "failed" && "You weren't charged. Please try again or contact our team."}
            {state.phase === "slow" && "Your payment is still being confirmed. It will appear here shortly, you don't need to pay again."}
          </DialogDescription>
        </DialogHeader>
        {state.phase !== "confirming" && <Button onClick={() => setState(null)}>Done</Button>}
      </DialogContent>
    </Dialog>
  );
}
