import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";
import { safeReturnPath, workshopPlans } from "./pricing";
import { typeBuyable, typeQuote, typedSessionLine } from "@/lib/session-types";

const input = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("session_credits"), therapistId: z.string().uuid(), sessionTypeId: z.string().uuid(), quantity: z.number().int().min(1).max(100), returnPath: z.string().max(200).optional() }),
  z.object({ kind: z.literal("program"), slug: z.string().min(1).max(100), plan: z.enum(["full", "pay2", "pay3"]).default("full"), returnPath: z.string().max(200).optional() }),
  z.object({ kind: z.literal("workshop"), eventId: z.string().uuid(), eventDateId: z.string().uuid(), attendance: z.enum(["in_person", "virtual"]), plan: z.enum(["full", "pay2", "pay3"]), returnPath: z.string().max(200).optional() }),
]);

async function memberCtx(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: m } = await supabaseAdmin.from("org_members").select("user_id").eq("org_id", org.id).eq("user_id", context.userId).maybeSingle();
  if (!m) throw new Error("Members only");
  return { orgId: org.id as string, admin: supabaseAdmin };
}

function origin() {
  const req = getRequest();
  const o = req.headers.get("origin");
  const url = new URL(req.url);
  if (o && new URL(o).host === (req.headers.get("x-forwarded-host") ?? url.host)) return o;
  return o && /^https:\/\/([a-z0-9-]+\.)*(lovable\.app|lovableproject\.com|healingbrokentrust\.com)$/.test(o) ? o : url.origin;
}

/** Creates a pending purchase + hosted Stripe Checkout session. Prices are always computed server-side. */
export const createCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await memberCtx(context);
    const { data: flag } = await admin.from("session_pricing").select("stripe_checkout_enabled").eq("org_id", orgId).maybeSingle();
    if (!flag?.stripe_checkout_enabled) throw new Error("Online checkout is not available yet");
    const { stripeClient, ensureCustomer } = await import("./stripe.server");
    const stripe = stripeClient();

    type Line = { name: string; unit: number; qty: number };
    let kind = data.kind, productIdentifier = "", description = "", line: Line, installments: number | null = null, intervalDays = 30;
    const metadata: Record<string, string> = {};

    if (data.kind === "session_credits") {
      const { data: t } = await admin.from("therapists").select("id, display_name, active").eq("org_id", orgId).eq("id", data.therapistId).maybeSingle();
      const { data: st } = await admin.from("therapist_session_types").select("*").eq("id", data.sessionTypeId).eq("therapist_id", data.therapistId).maybeSingle();
      if (!t || !t.active || !st || !typeBuyable(st)) throw new Error("This session can't be bought online yet.");
      const q = typeQuote(st, data.quantity);
      if (!q) throw new Error("That bundle isn't offered for this session type.");
      productIdentifier = "therapy-session";
      description = typedSessionLine(q.qty, st.name, t.display_name, st.minutes);
      line = { name: description, unit: q.unitCents, qty: q.qty };
      metadata["session_type_id"] = st.id;
      metadata["therapist_id"] = t.id;
    } else if (data.kind === "program") {
      const { data: product } = await admin.from("products").select("id, slug, name, price_cents, pay2_cents, pay3_cents, plan_interval_days, status, cta_type").eq("org_id", orgId).eq("slug", data.slug).maybeSingle();
      if (!product || !product.price_cents || product.slug === "therapy-session" || product.status !== "live" || product.cta_type === "discovery") throw new Error("This program isn't available for online enrollment yet.");
      const { data: ent } = await admin.from("member_entitlements").select("status").eq("user_id", context.userId).eq("product_id", product.id).maybeSingle();
      if (ent?.status === "active") throw new Error("You already have this program.");
      const { programPlans } = await import("@/lib/programs");
      const plan = programPlans(product).find((x) => x.key === data.plan);
      if (!plan) throw new Error("That payment plan isn't offered for this program.");
      productIdentifier = product.slug;
      description = `${product.name}${plan.installments > 1 ? `, ${plan.installments} payments` : ""}`;
      line = { name: product.name, unit: plan.amount, qty: 1 };
      installments = plan.installments > 1 ? plan.installments : null;
      intervalDays = product.plan_interval_days;
      metadata["plan"] = plan.key;
      metadata["product_id"] = product.id;
    } else {
      const { data: ev } = await admin.from("program_events").select("id, title, kind, program_only, published, price_full_cents, installment_2_cents, installment_3_cents, installment_interval_days").eq("org_id", orgId).eq("id", data.eventId).single();
      if (!ev || (ev.kind !== "intensive" && ev.kind !== "workshop") || !ev.published) throw new Error("Workshop not found");
      if (ev.program_only) throw new Error("This workshop is included with a program.");
      const plan = workshopPlans(ev).find((x) => x.key === data.plan);
      if (!plan) throw new Error("Enrollment opens soon.");
      const { data: date } = await admin.from("event_dates").select("id, starts_on, status").eq("event_id", ev.id).eq("id", data.eventDateId).maybeSingle();
      if (!date) throw new Error("That weekend isn't open for enrollment.");
      const { data: bookable } = await admin.rpc("workshop_date_bookable", { _date: date.id, _attendance: data.attendance, _user: context.userId });
      if (!bookable) throw new Error("That date is full or not open for this format. Please choose another.");
      const { data: reg } = await admin.from("event_registrations").select("purchase_id, status").eq("event_id", ev.id).eq("user_id", context.userId).maybeSingle();
      if (reg?.purchase_id && reg.status === "confirmed") throw new Error("You're already enrolled in the workshop.");
      productIdentifier = "workshop";
      description = `${ev.title}, ${date.starts_on} (${data.attendance === "in_person" ? "in person" : "virtual"})${plan.installments > 1 ? `, ${plan.installments} payments` : ""}`;
      line = { name: ev.title, unit: plan.amount, qty: 1 };
      installments = plan.installments > 1 ? plan.installments : null;
      intervalDays = ev.installment_interval_days;
      Object.assign(metadata, { event_id: ev.id, event_date_id: date.id, attendance: data.attendance, plan: plan.key });
    }

    const { customerId } = await ensureCustomer(admin, stripe, orgId, context.userId);
    const amountTotal = line.unit * line.qty * (installments ?? 1);
    const { data: purchase, error } = await admin.from("purchases").insert({
      org_id: orgId, member_id: context.userId, kind, product_identifier: productIdentifier, description,
      quantity: line.qty, unit_amount: line.unit, amount_total: amountTotal, stripe_customer_id: customerId,
      installments_total: installments, metadata,
    }).select("id").single();
    if (error || !purchase) throw new Error("Could not start checkout");

    const back = `${origin()}${safeReturnPath(data.returnPath)}`;
    const md = { ...metadata, purchase_id: purchase.id, member_id: context.userId, kind };
    const price_data = { currency: "usd", unit_amount: line.unit, product_data: { name: line.name } };
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      client_reference_id: purchase.id,
      metadata: md,
      success_url: `${back}?purchased=1&purchase=${purchase.id}`,
      cancel_url: `${back}?canceled=1&purchase=${purchase.id}`,
      ...(installments
        ? {
            mode: "subscription" as const,
            line_items: [{ quantity: 1, price_data: { ...price_data, recurring: { interval: "day" as const, interval_count: intervalDays } } }],
            subscription_data: { metadata: { ...md, installments_total: String(installments) } },
          }
        : {
            mode: "payment" as const,
            line_items: kind === "session_credits" ? [{ quantity: 1, price_data: { ...price_data, unit_amount: line.unit * line.qty } }] : [{ quantity: line.qty, price_data }],
            payment_intent_data: { metadata: md, description },
            invoice_creation: { enabled: true },
          }),
    }, { idempotencyKey: `checkout:${purchase.id}` });
    await admin.from("purchases").update({ stripe_checkout_session_id: session.id }).eq("id", purchase.id);
    if (!session.url) throw new Error("Checkout unavailable");
    return { url: session.url, purchaseId: purchase.id };
  });

async function adminCtx(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: ok } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id });
  if (!ok) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { orgId: org.id as string, admin: supabaseAdmin };
}

/** Full or partial refund through Stripe (admin + MFA only). Audit-logged; webhook reconciles too. */
export const refundPurchase = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), amountCents: z.number().int().positive().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin } = await adminCtx(context);
    const { data: p } = await admin.from("purchases").select("*").eq("id", data.id).single();
    if (!p || !["paid", "partially_refunded"].includes(p.status)) throw new Error("Only paid purchases can be refunded");
    const left = p.amount_total - p.amount_refunded;
    const amount = Math.min(data.amountCents ?? left, left);
    if (amount <= 0) throw new Error("Nothing left to refund");
    const { stripeClient } = await import("./stripe.server");
    const stripe = stripeClient();
    const intents = [...new Set([p.stripe_payment_intent_id, ...((((p.metadata ?? {}) as Record<string, unknown>)["payment_intents"] as string[]) ?? [])].filter(Boolean))] as string[];
    if (!intents.length) throw new Error("No Stripe payment found for this purchase");
    let remaining = amount;
    for (const pi of intents.reverse()) {
      if (remaining <= 0) break;
      const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] });
      const charge = intent.latest_charge as import("stripe").Stripe.Charge | null;
      const refundable = (charge?.amount ?? intent.amount_received) - (charge?.amount_refunded ?? 0);
      const take = Math.min(remaining, refundable);
      if (take <= 0) continue;
      await stripe.refunds.create({ payment_intent: pi, amount: take, metadata: { purchase_id: p.id, by: context.userId } }, { idempotencyKey: `refund:${p.id}:${p.amount_refunded}:${pi}:${take}` });
      remaining -= take;
    }
    const { applyRefund } = await import("./fulfil.server");
    await applyRefund(admin, p, p.amount_refunded + (amount - remaining), context.userId);
    return { refunded: amount - remaining };
  });

export const resendPurchaseConfirmation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin } = await adminCtx(context);
    const { data: p } = await admin.from("purchases").select("*").eq("id", data.id).single();
    if (!p || p.status === "pending" || p.status === "failed") throw new Error("Only paid purchases have a confirmation");
    const { sendConfirmation } = await import("./fulfil.server");
    const r = await sendConfirmation(admin, p, {}, `purchase-confirmed-${p.id}-resend-${Date.now()}`);
    await admin.from("audit_log").insert({ org_id: p.org_id, actor_id: context.userId, actor_role: "admin", action: "purchase.confirmation_resent", record_type: "purchase", record_id: p.id, is_test: p.is_test });
    return { sent: r.sent };
  });

export const retryStripeEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().min(1).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin } = await adminCtx(context);
    const { data: row } = await admin.from("stripe_events").select("payload").eq("id", data.id).single();
    if (!row) throw new Error("Event not found");
    const { runStoredEvent } = await import("./fulfil.server");
    const { stripeClient } = await import("./stripe.server");
    let stripe = null; try { stripe = stripeClient(); } catch { /* optional */ }
    const r = await runStoredEvent(admin, row.payload as never, { stripe });
    return { status: r.status };
  });

/** Admin-only connection summary: mode + whether both secrets are present (never values). */
export const getStripeStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await adminCtx(context);
    const { stripeMode } = await import("./stripe.server");
    return { mode: stripeMode(), keySet: !!process.env["STRIPE_SECRET_KEY"], webhookSet: !!process.env["STRIPE_WEBHOOK_SECRET"] };
  });
