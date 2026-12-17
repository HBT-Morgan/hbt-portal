import { Switch } from "@/components/ui/switch";
import { usePricing } from "@/lib/credits";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { useAudit } from "@/lib/security-client";
import { dollars } from "@/lib/credits";
import { getStripeStatus, refundPurchase, resendPurchaseConfirmation, retryStripeEvent } from "@/lib/stripe/checkout.functions";
import { PURCHASE_STATUS } from "@/components/portal/PurchasesList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/_portal/admin/payments")({
  head: () => ({ meta: [
    { title: "Payments | HBT Portal Admin" },
    { name: "description", content: "Stripe purchases, refunds and webhook health for the Healing Broken Trust Portal." },
    { property: "og:title", content: "Payments | HBT Portal Admin" },
    { property: "og:description", content: "Stripe purchases, refunds and webhook health." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: PaymentsAdmin,
});

const KIND: Record<string, string> = { session_credits: "1-on-1 sessions", program: "Program", workshop: "Workshop" };
type Row = { id: string; member_id: string; kind: string; description: string; quantity: number; amount_total: number; amount_refunded: number; status: string; created_at: string; paid_at: string | null; stripe_payment_intent_id: string | null; stripe_subscription_id: string | null; stripe_checkout_session_id: string | null; needs_review: string | null; is_test: boolean };

function stripeLink(r: Row, mode: string) {
  const base = `https://dashboard.stripe.com/${mode === "test" ? "test/" : ""}`;
  if (r.stripe_payment_intent_id) return `${base}payments/${r.stripe_payment_intent_id}`;
  if (r.stripe_subscription_id) return `${base}subscriptions/${r.stripe_subscription_id}`;
  return null;
}

function PaymentsAdmin() {
  const { org } = useOrg();
  const qc = useQueryClient();
  const audit = useAudit();
  const [status, setStatus] = useState("all");
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [showTest, setShowTest] = useState(false);
  const [refund, setRefund] = useState<Row | null>(null);
  const statusFn = useServerFn(getStripeStatus);
  const resend = useServerFn(resendPurchaseConfirmation);
  const retry = useServerFn(retryStripeEvent);
  const stripe = useQuery({ queryKey: ["stripe-status"], queryFn: () => statusFn() });
  const { data } = useQuery({
    queryKey: ["admin-purchases", org.id],
    queryFn: async () => {
      const [p, people] = await Promise.all([
        supabase.from("purchases").select("id, member_id, kind, description, quantity, amount_total, amount_refunded, status, created_at, paid_at, stripe_payment_intent_id, stripe_subscription_id, stripe_checkout_session_id, needs_review, is_test").eq("org_id", org.id).order("created_at", { ascending: false }).limit(1000),
        supabase.from("profiles").select("id, first_name, last_name, email"),
      ]);
      return { rows: (p.data ?? []) as Row[], people: people.data ?? [] };
    },
  });
  const health = useQuery({
    queryKey: ["stripe-health"],
    queryFn: async () => {
      const [last, failed] = await Promise.all([
        supabase.from("stripe_events").select("id, type, received_at, status").order("received_at", { ascending: false }).limit(1).maybeSingle(),
        supabase.from("stripe_events").select("id, type, received_at, error, attempts").eq("status", "failed").order("received_at", { ascending: false }).limit(20),
      ]);
      return { last: last.data, failed: failed.data ?? [] };
    },
  });
  const name = (id: string) => { const p = data?.people.find((x) => x.id === id); return [p?.first_name, p?.last_name].filter(Boolean).join(" ") || p?.email || "-"; };
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => (showTest || !r.is_test) && (status === "all" || r.status === status) && (kind === "all" || r.kind === kind) && (!search || `${name(r.member_id)} ${r.description}`.toLowerCase().includes(search.toLowerCase()))), [data, status, kind, search, showTest]);
  const paidTotal = rows.reduce((a, r) => a + (r.status === "pending" || r.status === "failed" ? 0 : r.amount_total - r.amount_refunded), 0);

  function csv() {
    const out = rows.filter((r) => !r.is_test);
    audit({ action: "export.csv", recordType: "purchases", rows: out.length });
    const esc = (x: string) => `"${x.replace(/"/g, '""')}"`;
    const lines = [["Date", "Member", "Item", "Type", "Qty", "Amount", "Refunded", "Status", "Stripe payment"], ...out.map((r) => [r.paid_at ?? r.created_at, name(r.member_id), r.description, KIND[r.kind] ?? r.kind, String(r.quantity), (r.amount_total / 100).toFixed(2), (r.amount_refunded / 100).toFixed(2), PURCHASE_STATUS[r.status] ?? r.status, r.stripe_payment_intent_id ?? r.stripe_subscription_id ?? ""])];
    const blob = new Blob([lines.map((l) => l.map((c) => esc(String(c))).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  async function doResend(r: Row) {
    try { const res = await resend({ data: { id: r.id } }); toast.success(res.sent ? "Confirmation sent" : "Not sent (address suppressed or test account)"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  }
  async function doRetry(id: string) {
    try { const r = await retry({ data: { id } }); toast.success(`Event ${r.status}`); void health.refetch(); void qc.invalidateQueries({ queryKey: ["admin-purchases"] }); } catch (e) { toast.error(e instanceof Error ? e.message : "Still failing"); void health.refetch(); }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl">Payments</h1><p className="text-sm text-muted-foreground">Purchases made through Stripe checkout in the portal.</p></div>
        {stripe.data && <span className={`rounded-full px-3 py-1 text-xs font-semibold ${stripe.data.mode === "test" ? "bg-accent text-foreground" : "bg-success/10 text-success"}`}>Stripe {stripe.data.mode === "test" ? "test mode" : "live"}{!stripe.data.webhookSet ? " · webhook secret missing" : ""}</span>}
      </div>

      <CheckoutToggle orgId={org.id} />

      <div className="rounded-xl border bg-card p-5" data-webhook-health>
        <p className="font-semibold">Webhook health</p>
        <p className="mt-1 text-sm text-muted-foreground">{health.data?.last ? `Last event: ${health.data.last.type} · ${new Date(health.data.last.received_at).toLocaleString()} · ${health.data.last.status}` : "No events received yet."}</p>
        {!!health.data?.failed.length && <ul className="mt-3 divide-y text-sm">{health.data.failed.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><span className="font-medium">{f.type}</span> · {new Date(f.received_at).toLocaleString()} · {f.attempts} tries · <span className="text-muted-foreground">{f.error}</span></span><Button size="sm" variant="outline" onClick={() => doRetry(f.id)}>Retry</Button></li>)}</ul>}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label htmlFor="pay-search">Search</Label><Input id="pay-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Member or item" /></div>
        <div className="space-y-1"><Label>Status</Label><Select value={status} onValueChange={setStatus}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{Object.entries(PURCHASE_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Type</Label><Select value={kind} onValueChange={setKind}><SelectTrigger className="w-44"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem>{Object.entries(KIND).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} /> Show QA test rows</label>
        <Button variant="outline" onClick={csv} disabled={!rows.length}>Export CSV</Button>
        <p className="pb-2 text-sm text-muted-foreground">{rows.length} purchase{rows.length === 1 ? "" : "s"} · net {dollars(paidTotal)}</p>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="border-b text-left text-muted-foreground"><tr><th className="p-3">Date</th><th className="p-3">Member</th><th className="p-3">Item</th><th className="p-3">Qty</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Stripe</th><th className="p-3 text-right">Actions</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => {
              const link = stripeLink(r, stripe.data?.mode ?? "test");
              const paid = r.status === "paid" || r.status === "partially_refunded";
              return (
                <tr key={r.id}>
                  <td className="p-3 whitespace-nowrap">{new Date(r.paid_at ?? r.created_at).toLocaleDateString()}</td>
                  <td className="p-3">{name(r.member_id)}</td>
                  <td className="p-3">{r.description}{r.needs_review && <p className="text-xs font-semibold text-destructive">{r.needs_review}</p>}</td>
                  <td className="p-3">{r.quantity}</td>
                  <td className="p-3 whitespace-nowrap">{dollars(r.amount_total)}{r.amount_refunded > 0 && <span className="block text-xs text-muted-foreground">−{dollars(r.amount_refunded)}</span>}</td>
                  <td className="p-3">{PURCHASE_STATUS[r.status] ?? r.status}</td>
                  <td className="p-3">{link ? <a className="text-primary hover:underline" href={link} target="_blank" rel="noopener noreferrer">Open</a> : "-"}</td>
                  <td className="p-3 text-right whitespace-nowrap">{paid && <Button size="sm" variant="outline" onClick={() => setRefund(r)}>Refund</Button>} {r.status !== "pending" && r.status !== "failed" && <Button size="sm" variant="ghost" onClick={() => doResend(r)}>Resend</Button>}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">No purchases yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {refund && <RefundDialog row={refund} onClose={() => { setRefund(null); void qc.invalidateQueries({ queryKey: ["admin-purchases"] }); }} />}
    </div>
  );
}

function RefundDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const left = row.amount_total - row.amount_refunded;
  const [amount, setAmount] = useState(String(left / 100));
  const [busy, setBusy] = useState(false);
  const doRefund = useServerFn(refundPurchase);
  async function go() {
    const cents = Math.round(Number(amount) * 100);
    if (!(cents > 0 && cents <= left)) { toast.error(`Enter an amount up to ${dollars(left)}`); return; }
    setBusy(true);
    try { const r = await doRefund({ data: { id: row.id, amountCents: cents } }); toast.success(`Refunded ${dollars(r.refunded)}`); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Refund failed"); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Refund purchase</DialogTitle><DialogDescription>{row.description} · up to {dollars(left)} refundable. Unused credits are removed; a full refund also removes access.</DialogDescription></DialogHeader>
        <div className="space-y-1"><Label htmlFor="refund-amount">Amount ($)</Label><Input id="refund-amount" type="number" min={0.5} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={go} disabled={busy}>{busy ? "Refunding…" : "Refund"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CheckoutToggle({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const pricing = usePricing(orgId);
  const on = pricing.data?.stripe_checkout_enabled === true;
  const [busy, setBusy] = useState(false);
  async function flip(next: boolean) {
    setBusy(true);
    const { data: rows, error } = await supabase.from("session_pricing").update({ stripe_checkout_enabled: next, updated_at: new Date().toISOString() }).eq("org_id", orgId).select("org_id");
    setBusy(false);
    if (error || !rows?.length) { toast.error("Could not change checkout setting"); return; }
    toast.success(next ? "Stripe checkout is on for members" : "Members now use the GHL checkout links");
    void qc.invalidateQueries({ queryKey: ["session-pricing", orgId] });
  }
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-card p-5" data-stripe-toggle>
      <div className="max-w-xl">
        <Label htmlFor="stripe-checkout-enabled" className="font-semibold">Stripe checkout for members</Label>
        <p className="mt-1 text-sm text-muted-foreground">{on ? "Members buy sessions, programs and the workshop through Stripe in the portal." : "Off: members see the existing GHL checkout links. Turn on once your Stripe key can create checkouts."}</p>
      </div>
      <Switch id="stripe-checkout-enabled" checked={on} disabled={busy || pricing.isPending} onCheckedChange={flip} />
    </div>
  );
}
