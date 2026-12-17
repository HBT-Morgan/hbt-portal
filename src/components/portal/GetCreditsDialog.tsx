import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { dollars, markCheckoutStarted, useStripeCheckoutEnabled } from "@/lib/credits";
import { lengthLabel, typeBuyable, typeOptions, type SessionType } from "@/lib/session-types";
import { createCheckout } from "@/lib/stripe/checkout.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BookCallDialog } from "./BookCallDialog";

export function GetCreditsButton({ className, variant }: { className?: string; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className={className} variant={variant} onClick={() => setOpen(true)}>Buy sessions</Button>
      <GetCreditsDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export function usePurchasableTherapists(orgId: string, userId: string, enabled = true) {
  return useQuery({
    queryKey: ["purchasable-therapists", orgId, userId],
    enabled,
    queryFn: async () => {
      const [t, ty, prof] = await Promise.all([
        supabase.from("therapists").select("id, display_name, title, photo_url, active, is_mock").eq("org_id", orgId).eq("active", true).order("display_name"),
        supabase.from("therapist_session_types").select("*").eq("org_id", orgId).eq("active", true).order("sort"),
        supabase.from("profiles").select("preferred_therapist_id").eq("id", userId).maybeSingle(),
      ]);
      const types = ((ty.data ?? []) as SessionType[]).filter(typeBuyable);
      const therapists = (t.data ?? []).map((x) => ({ ...x, types: types.filter((y) => y.therapist_id === x.id) })).filter((x) => x.types.length > 0);
      return { therapists, preferred: prof.data?.preferred_therapist_id ?? null };
    },
  });
}

/** Therapist → 1 session or a bundle → Stripe checkout (when switched on in Admin → Payments). */
export function GetCreditsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { org, userId } = useOrg();
  const stripeOn = useStripeCheckoutEnabled(org.id);
  const { data } = usePurchasableTherapists(org.id, userId, open);
  const [tid, setTid] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [call, setCall] = useState(false);
  const checkout = useServerFn(createCheckout);
  const list = data?.therapists ?? [];

  useEffect(() => {
    if (!open || tid || !list.length) return;
    setTid(list.find((t) => t.id === data?.preferred)?.id ?? list[0]!.id);
  }, [open, tid, list, data?.preferred]);

  const t = list.find((x) => x.id === tid);
  const ty = t?.types.find((x) => x.id === typeId) ?? t?.types[0];
  const options = ty ? typeOptions(ty) : [];
  const chosen = options.find((o) => o.qty === qty) ?? options[0];

  async function go() {
    if (!t || !ty || !chosen) return;
    if (!stripeOn) { setCall(true); return; }
    setBusy(true);
    try {
      markCheckoutStarted();
      const r = await checkout({ data: { kind: "session_credits", therapistId: t.id, sessionTypeId: ty.id, quantity: chosen.qty, returnPath: window.location.pathname } });
      window.location.assign(r.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Checkout is unavailable right now");
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Buy sessions</DialogTitle>
            <DialogDescription>Choose a therapist, then 1 session or a bundle.</DialogDescription>
          </DialogHeader>
          {list.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sessions can't be bought online right now. Please book a call and our team will help.</p>
          ) : (
            <div className="space-y-5">
              <fieldset>
                <legend className="mb-2 text-sm font-semibold">Therapist</legend>
                <div className="grid gap-2">
                  {list.map((x) => (
                    <button key={x.id} type="button" aria-pressed={x.id === tid} onClick={() => { setTid(x.id); setTypeId(null); setQty(1); }}
                      className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${x.id === tid ? "border-primary bg-row-active" : "hover:bg-row-hover"}`}>
                      {x.photo_url ? <img src={x.photo_url} alt="" className="h-12 w-12 rounded-full object-cover" /> : <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary font-display text-lg">{x.display_name.charAt(0)}</span>}
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{x.display_name}</span>
                        <span className="block text-xs text-muted-foreground">{[x.title, x.types.map((y) => y.name).join(", ")].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="text-sm font-semibold">from {dollars(Math.min(...x.types.map((y) => y.price_cents!)))}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              {t && (
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Session type</legend>
                  <div className="grid gap-2">
                    {t.types.map((y) => (
                      <button key={y.id} type="button" aria-pressed={y.id === ty?.id} onClick={() => { setTypeId(y.id); setQty(1); }}
                        className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${y.id === ty?.id ? "border-primary bg-row-active" : "hover:bg-row-hover"}`}>
                        <span><span className="block font-semibold">{y.name}</span><span className="block text-xs text-muted-foreground">{lengthLabel(y.minutes)}</span></span>
                        <span className="text-sm font-semibold">{dollars(y.price_cents!)}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              {t && ty && (
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">How many sessions?</legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {options.map((o) => (
                      <button key={o.qty} type="button" aria-pressed={o.qty === chosen?.qty} onClick={() => setQty(o.qty)}
                        className={`rounded-xl border p-3 text-left transition ${o.qty === chosen?.qty ? "border-primary bg-row-active" : "hover:bg-row-hover"}`}>
                        <span className="block font-semibold">{o.qty === 1 ? "1 session" : `${o.qty} sessions`}</span>
                        <span className="block text-xs text-muted-foreground">{dollars(o.unitCents)} each</span>
                        {o.discountPct > 0 && <span className="mt-1 block text-xs font-semibold text-primary">Save {o.discountPct}%</span>}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              {chosen && (
                <div className="rounded-xl border bg-card p-4">
                  <dl className="space-y-1 text-sm">
                    <div className="flex justify-between"><dt className="text-muted-foreground">Per session</dt><dd>{dollars(chosen.unitCents)}</dd></div>
                    <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd className="font-display text-2xl">{dollars(chosen.totalCents)}</dd></div>
                  </dl>
                  {chosen.savingCents > 0 && <p className="mt-1 text-sm font-semibold text-primary">You save {dollars(chosen.savingCents)}</p>}
                  <Button className="mt-4 w-full" onClick={go} disabled={busy}>{busy ? "Opening secure checkout…" : stripeOn ? "Continue to secure checkout" : "Book a call to buy"}</Button>
                  {!stripeOn && <p className="mt-2 text-xs text-muted-foreground">Online checkout opens soon. Our team can set this up for you on a short call.</p>}
                </div>
              )}
            </div>
          )}
          {stripeOn && <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" /> Secure payment by Stripe. Your sessions appear as soon as payment is confirmed.</p>}
          {list.length === 0 && <Button onClick={() => setCall(true)}>Book a call</Button>}
        </DialogContent>
      </Dialog>
      <BookCallDialog open={call} onOpenChange={setCall} />
    </>
  );
}
