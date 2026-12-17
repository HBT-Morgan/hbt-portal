// Server-only: webhook-driven fulfilment. Every effect is idempotent (conditional status updates +
// dedupe keys), so Stripe retries and admin "Retry" can never double-grant.
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { creditsForRefund, refundStatus } from "./pricing";

type Admin = SupabaseClient<Database>;
type Purchase = Database["public"]["Tables"]["purchases"]["Row"];
type Meta = Record<string, unknown>;

export const STRIPE_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.deleted",
] as const;

export type FulfilDeps = { stripe?: Stripe | null; sendEmail?: (template: string, to: string, data: Meta, key: string) => Promise<unknown> };

const meta = (p: Purchase) => (p.metadata ?? {}) as Meta;
const idOf = (v: unknown) => (typeof v === "string" ? v : v && typeof v === "object" && "id" in v ? String((v as { id: string }).id) : null);

async function load(admin: Admin, id: string) {
  const { data } = await admin.from("purchases").select("*").eq("id", id).maybeSingle();
  return data;
}
async function patch(admin: Admin, id: string, p: Partial<Purchase>) {
  const { error } = await admin.from("purchases").update({ ...p, updated_at: new Date().toISOString() } as never).eq("id", id);
  if (error) throw new Error(error.message);
}

async function auditPurchase(admin: Admin, p: Purchase, action: string, extra: Meta = {}) {
  await admin.from("audit_log").insert({
    org_id: p.org_id, actor_id: (extra["actor_id"] as string | undefined) ?? null, actor_role: extra["actor_id"] ? "admin" : "system",
    action, record_type: "purchase", record_id: p.id, is_test: p.is_test,
    meta: { kind: p.kind, product: p.product_identifier, amount_total: p.amount_total, amount_refunded: p.amount_refunded, ...extra } as NonNullable<Json>,
  });
}

/** Branded "You're all set" email. QA addresses are never mailed. */
export async function sendConfirmation(admin: Admin, p: Purchase, deps: FulfilDeps = {}, key = `purchase-confirmed-${p.id}`) {
  const { data: prof } = await admin.from("profiles").select("email, first_name").eq("id", p.member_id).single();
  if (!prof?.email) return { sent: false };
  const data = { firstName: prof.first_name, description: p.description, kind: p.kind, amount: p.amount_total, installments: p.installments_total, receiptUrl: p.receipt_url };
  if (deps.sendEmail) { await deps.sendEmail("purchase-confirmed", prof.email, data, key); return { sent: true }; }
  if (/^qa-.*@hbt\.example$/i.test(prof.email)) return { sent: false };
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  return sendTemplateEmail("purchase-confirmed", prof.email, { templateData: data, idempotencyKey: key });
}

async function grantFor(admin: Admin, p: Purchase) {
  const m = meta(p);
  if (p.kind === "session_credits") {
    const { data: product } = await admin.from("products").select("id").eq("org_id", p.org_id).eq("slug", p.product_identifier).maybeSingle();
    const { data: lot, error } = await admin.rpc("grant_session_lot", { _org: p.org_id, _user: p.member_id, _qty: p.quantity, _unit_cents: p.unit_amount, _source: "stripe", _product: product?.id ?? (null as never), _dedupe: `stripe:${p.id}`, _is_test: p.is_test, _therapist: (typeof m["therapist_id"] === "string" ? m["therapist_id"] : null) as never , _session_type: (typeof m["session_type_id"] === "string" ? m["session_type_id"] : null) as never });
    if (error) throw new Error(error.message);
    const { data: row } = await admin.from("session_credit_lots").select("id").eq("dedupe_key", `stripe:${p.id}`).single();
    if (row) await admin.from("session_credit_lots").update({ purchase_id: p.id }).eq("id", row.id);
    return { lot_id: row?.id ?? lot };
  }
  if (p.kind === "program") {
    const { data: product } = await admin.from("products").select("id, session_credits").eq("org_id", p.org_id).eq("slug", p.product_identifier).single();
    if (!product) throw new Error("Unknown product");
    // Same code path as the GHL webhook's grant_access.
    const { applyProductAccess } = await import("@/lib/ghl/service.server");
    await applyProductAccess(admin, { orgId: p.org_id, userId: p.member_id, productId: product.id, productCredits: product.session_credits, action: "grant_access", source: "stripe", eventId: `stripe:${p.id}` });
    return {};
  }
  // workshop
  const row = { org_id: p.org_id, event_id: String(m["event_id"]), user_id: p.member_id, event_date_id: String(m["event_date_id"]), attendance: String(m["attendance"]), status: "confirmed", source: "stripe", needs_follow_up: false, confirmed_at: new Date().toISOString(), purchase_id: p.id, updated_at: new Date().toISOString() };
  const { error } = await admin.from("event_registrations").upsert(row, { onConflict: "event_id,user_id" });
  if (error) throw new Error(error.message);
  return {};
}

/** pending → paid exactly once, then grant + GHL outbox + audit + email. */
export async function markPaid(admin: Admin, purchaseId: string, ids: { paymentIntentId?: string | null; subscriptionId?: string | null; customerId?: string | null }, deps: FulfilDeps = {}) {
  const now = new Date().toISOString();
  const { data: claimed } = await admin.from("purchases").update({
    status: "paid", paid_at: now, updated_at: now,
    ...(ids.paymentIntentId ? { stripe_payment_intent_id: ids.paymentIntentId } : {}),
    ...(ids.subscriptionId ? { stripe_subscription_id: ids.subscriptionId } : {}),
    ...(ids.customerId ? { stripe_customer_id: ids.customerId } : {}),
  }).eq("id", purchaseId).in("status", ["pending", "failed"]).select("*").maybeSingle();
  if (!claimed) return { changed: false };
  try {
    const extra = await grantFor(admin, claimed);
    let receipt: string | null = null;
    if (deps.stripe && ids.paymentIntentId) {
      try {
        const pi = await deps.stripe.paymentIntents.retrieve(ids.paymentIntentId, { expand: ["latest_charge"] });
        receipt = (pi.latest_charge as Stripe.Charge | null)?.receipt_url ?? null;
      } catch { /* receipt link is optional */ }
    }
    const paymentIntents = ids.paymentIntentId ? [...new Set([...(((meta(claimed)["payment_intents"] as string[]) ?? [])), ids.paymentIntentId])] : (meta(claimed)["payment_intents"] as string[] | undefined) ?? [];
    await patch(admin, claimed.id, { metadata: { ...meta(claimed), ...extra, payment_intents: paymentIntents } as NonNullable<Json>, ...(receipt ? { receipt_url: receipt } : {}) });
  } catch (e) {
    // Roll the claim back so a retry re-runs fulfilment.
    await patch(admin, claimed.id, { status: "pending", paid_at: null });
    throw e;
  }
  const fresh = (await load(admin, claimed.id))!;
  const { enqueue } = await import("@/lib/ghl/service.server");
  await enqueue(admin, fresh.org_id, fresh.member_id, "purchase_paid", { purchase_id: fresh.id, product_identifier: fresh.product_identifier, description: fresh.description, amount_cents: fresh.amount_total, payment_intent: fresh.stripe_payment_intent_id ?? fresh.stripe_subscription_id ?? "", date: now.slice(0, 10) }, `${fresh.is_test ? "qa-" : ""}purchase_paid:${fresh.id}`);
  await auditPurchase(admin, fresh, "purchase.paid");
  try { await sendConfirmation(admin, fresh, deps); } catch (e) { console.error("Purchase confirmation email failed", e); }
  return { changed: true };
}

/** Applies a cumulative refunded amount: status, unused-credit removal (pro-rata), access revocation on full refund. */
export async function applyRefund(admin: Admin, p: Purchase, refundedTotal: number, actorId: string | null = null) {
  if (refundedTotal <= p.amount_refunded) return { changed: false };
  const m = meta(p);
  const status = refundStatus(p.amount_total, refundedTotal);
  const update: Partial<Purchase> = { amount_refunded: refundedTotal, status };
  let review: string | null = p.needs_review;
  if (p.kind === "session_credits" && m["lot_id"]) {
    const target = creditsForRefund(refundedTotal, p.unit_amount, p.quantity);
    const already = Number(m["credits_removed"] ?? 0);
    const want = Math.max(0, target - already);
    if (want > 0) {
      const lotId = String(m["lot_id"]);
      const { data: rem } = await admin.rpc("lot_remaining", { _lot: lotId });
      const take = Math.min(want, Number(rem ?? 0));
      if (take > 0) {
        const { error } = await admin.from("session_credit_ledger").insert({ org_id: p.org_id, user_id: p.member_id, delta: -take, reason: "refund", lot_id: lotId, dedupe_key: `refund:${p.id}:${already + take}`, is_test: p.is_test });
        if (error && !/duplicate/i.test(error.message)) throw new Error(error.message);
      }
      if (take < want) review = `Refund covers ${want} credit${want === 1 ? "" : "s"} but only ${take} unused, ${want - take} already used. Review manually.`;
      update.metadata = { ...m, credits_removed: already + take } as NonNullable<Json>;
    }
  }
  if (status === "refunded" && p.kind === "program") {
    const { data: product } = await admin.from("products").select("id, session_credits").eq("org_id", p.org_id).eq("slug", p.product_identifier).single();
    if (product) {
      const { applyProductAccess } = await import("@/lib/ghl/service.server");
      await applyProductAccess(admin, { orgId: p.org_id, userId: p.member_id, productId: product.id, productCredits: product.session_credits, action: "remove_access", source: "stripe" });
    }
  }
  if (status === "refunded" && p.kind === "workshop") {
    await admin.from("event_registrations").delete().eq("purchase_id", p.id);
  }
  update.needs_review = review;
  // Conditional on the old refunded amount so concurrent refunds can't both apply.
  const { data: done } = await admin.from("purchases").update({ ...update, updated_at: new Date().toISOString() } as never).eq("id", p.id).eq("amount_refunded", p.amount_refunded).select("*").maybeSingle();
  if (!done) return { changed: false };
  const { enqueue } = await import("@/lib/ghl/service.server");
  const delta = refundedTotal - p.amount_refunded;
  await enqueue(admin, p.org_id, p.member_id, "purchase_refunded", { purchase_id: p.id, product_identifier: p.product_identifier, description: p.description, amount_cents: delta, date: new Date().toISOString().slice(0, 10) }, `${p.is_test ? "qa-" : ""}purchase_refunded:${p.id}:${refundedTotal}`);
  await auditPurchase(admin, done, "purchase.refunded", { refund_cents: delta, ...(actorId ? { actor_id: actorId } : {}) });
  return { changed: true };
}

async function purchaseForPaymentIntent(admin: Admin, pi: string | null, purchaseId?: string | null) {
  if (purchaseId) { const p = await load(admin, purchaseId); if (p) return p; }
  if (!pi) return null;
  const { data } = await admin.from("purchases").select("*").eq("stripe_payment_intent_id", pi).maybeSingle();
  if (data) return data;
  const { data: viaMeta } = await admin.from("purchases").select("*").contains("metadata", { payment_intents: [pi] } as never).maybeSingle();
  return viaMeta;
}

function invoiceSubscription(inv: Stripe.Invoice) {
  const i = inv as unknown as Meta & { parent?: { subscription_details?: { subscription?: unknown; metadata?: Meta } } };
  return {
    subscriptionId: idOf(i.parent?.subscription_details?.subscription ?? i["subscription"]),
    purchaseId: (i.parent?.subscription_details?.metadata?.["purchase_id"] as string | undefined) ?? null,
  };
}

async function invoicePaymentIntent(stripe: Stripe | null | undefined, inv: Stripe.Invoice) {
  const direct = idOf((inv as unknown as Meta)["payment_intent"]);
  if (direct || !stripe) return direct;
  try {
    const list = await stripe.invoicePayments.list({ invoice: inv.id! , limit: 3 });
    for (const pay of list.data) { const id = idOf((pay.payment as unknown as Meta)?.["payment_intent"]); if (id) return id; }
  } catch { /* optional */ }
  return null;
}

/** Dispatches one verified Stripe event. Returns the purchase it touched (if any). */
export async function handleStripeEvent(admin: Admin, event: Stripe.Event, deps: FulfilDeps = {}): Promise<{ purchaseId: string | null; status: "processed" | "ignored" }> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object as Stripe.Checkout.Session;
      const pid = s.metadata?.["purchase_id"] ?? s.client_reference_id;
      if (!pid) return { purchaseId: null, status: "ignored" };
      if (s.payment_status !== "paid" && s.payment_status !== "no_payment_required") {
        return { purchaseId: pid, status: "ignored" }; // async methods finish later
      }
      await markPaid(admin, pid, { paymentIntentId: idOf(s.payment_intent), subscriptionId: idOf(s.subscription), customerId: idOf(s.customer) }, deps);
      if (s.mode === "subscription") {
        const p = await load(admin, pid);
        if (p && p.installments_paid < 1) await patch(admin, pid, { installments_paid: 1 });
      }
      return { purchaseId: pid, status: "processed" };
    }
    case "checkout.session.async_payment_failed": {
      const s = event.data.object as Stripe.Checkout.Session;
      const pid = s.metadata?.["purchase_id"] ?? s.client_reference_id;
      if (!pid) return { purchaseId: null, status: "ignored" };
      await admin.from("purchases").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", pid).eq("status", "pending");
      return { purchaseId: pid, status: "processed" };
    }
    case "charge.refunded": {
      const c = event.data.object as Stripe.Charge;
      const p = await purchaseForPaymentIntent(admin, idOf(c.payment_intent), c.metadata?.["purchase_id"]);
      if (!p) return { purchaseId: null, status: "ignored" };
      const m = meta(p);
      const byCharge = { ...((m["refunds_by_charge"] as Record<string, number>) ?? {}), [c.id]: c.amount_refunded };
      const total = Object.values(byCharge).reduce((a, b) => a + b, 0);
      await patch(admin, p.id, { metadata: { ...m, refunds_by_charge: byCharge } as NonNullable<Json> });
      await applyRefund(admin, (await load(admin, p.id))!, total);
      return { purchaseId: p.id, status: "processed" };
    }
    case "invoice.paid": {
      const inv = event.data.object as Stripe.Invoice;
      const { subscriptionId, purchaseId } = invoiceSubscription(inv);
      let p = purchaseId ? await load(admin, purchaseId) : null;
      if (!p && subscriptionId) p = (await admin.from("purchases").select("*").eq("stripe_subscription_id", subscriptionId).maybeSingle()).data;
      if (!p) return { purchaseId: null, status: "ignored" };
      const pi = await invoicePaymentIntent(deps.stripe, inv);
      const m = meta(p);
      const invoices = (m["paid_invoices"] as string[]) ?? [];
      if (invoices.includes(inv.id!)) return { purchaseId: p.id, status: "ignored" };
      const paid = invoices.length + 1;
      await patch(admin, p.id, {
        installments_paid: Math.max(paid, p.installments_paid),
        metadata: { ...m, paid_invoices: [...invoices, inv.id!], payment_intents: [...new Set([...(((m["payment_intents"] as string[]) ?? [])), ...(pi ? [pi] : [])])] } as NonNullable<Json>,
        ...(subscriptionId && !p.stripe_subscription_id ? { stripe_subscription_id: subscriptionId } : {}),
        ...(p.needs_review?.startsWith("Installment payment failed") ? { needs_review: null } : {}),
      });
      if (p.status === "pending") await markPaid(admin, p.id, { paymentIntentId: pi, subscriptionId, customerId: idOf(inv.customer) }, deps);
      // Fixed number of installments: stop the subscription after the last one.
      if (p.installments_total && paid >= p.installments_total && subscriptionId && deps.stripe) {
        try { await deps.stripe.subscriptions.cancel(subscriptionId); } catch (e) { console.error("Could not end installment plan", e); }
      }
      return { purchaseId: p.id, status: "processed" };
    }
    case "invoice.payment_failed": {
      const inv = event.data.object as Stripe.Invoice;
      const { subscriptionId, purchaseId } = invoiceSubscription(inv);
      let p = purchaseId ? await load(admin, purchaseId) : null;
      if (!p && subscriptionId) p = (await admin.from("purchases").select("*").eq("stripe_subscription_id", subscriptionId).maybeSingle()).data;
      if (!p) return { purchaseId: null, status: "ignored" };
      await patch(admin, p.id, { needs_review: `Installment payment failed on ${new Date().toISOString().slice(0, 10)}` });
      const { data: prof } = await admin.from("profiles").select("email, first_name").eq("id", p.member_id).single();
      if (prof?.email) {
        const data = { firstName: prof.first_name, description: p.description, amount: inv.amount_due, payUrl: inv.hosted_invoice_url ?? null };
        const key = `payment-failed-${inv.id}-${event.id}`;
        try {
          if (deps.sendEmail) await deps.sendEmail("payment-failed", prof.email, data, key);
          else if (!/^qa-.*@hbt\.example$/i.test(prof.email)) {
            const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
            await sendTemplateEmail("payment-failed", prof.email, { templateData: data, idempotencyKey: key });
          }
        } catch (e) { console.error("Payment-failed email failed", e); }
      }
      await auditPurchase(admin, p, "purchase.payment_failed");
      return { purchaseId: p.id, status: "processed" };
    }
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      const pid = sub.metadata?.["purchase_id"];
      const p = pid ? await load(admin, pid) : (await admin.from("purchases").select("*").eq("stripe_subscription_id", sub.id).maybeSingle()).data;
      if (!p) return { purchaseId: null, status: "ignored" };
      if (p.installments_total && p.installments_paid < p.installments_total) {
        await patch(admin, p.id, { needs_review: `Installment plan ended after ${p.installments_paid} of ${p.installments_total} payments` });
      }
      return { purchaseId: p.id, status: "processed" };
    }
    default:
      return { purchaseId: null, status: "ignored" };
  }
}

/** Records + processes a verified event. Duplicates of processed events are skipped; failures stay retryable. */
export async function ingestStripeEvent(admin: Admin, event: Stripe.Event, deps: FulfilDeps = {}) {
  const { data: existing } = await admin.from("stripe_events").select("id, status").eq("id", event.id).maybeSingle();
  if (existing && (existing.status === "processed" || existing.status === "ignored")) return { duplicate: true as const };
  if (!existing) {
    const { error } = await admin.from("stripe_events").insert({ id: event.id, type: event.type, livemode: event.livemode, payload: event as unknown as NonNullable<Json> });
    if (error) {
      if (/duplicate/i.test(error.message)) return { duplicate: true as const };
      throw new Error(error.message);
    }
  }
  return runStoredEvent(admin, event, deps);
}

export async function runStoredEvent(admin: Admin, event: Stripe.Event, deps: FulfilDeps = {}) {
  const { data: row } = await admin.from("stripe_events").select("attempts").eq("id", event.id).single();
  try {
    const r = await handleStripeEvent(admin, event, deps);
    await admin.from("stripe_events").update({ status: r.status, purchase_id: r.purchaseId, error: null, attempts: (row?.attempts ?? 0) + 1, processed_at: new Date().toISOString() }).eq("id", event.id);
    return { duplicate: false as const, ...r };
  } catch (e) {
    const msg = (e instanceof Error ? e.message : "Failed").slice(0, 500);
    await admin.from("stripe_events").update({ status: "failed", error: msg, attempts: (row?.attempts ?? 0) + 1 }).eq("id", event.id);
    throw e;
  }
}
