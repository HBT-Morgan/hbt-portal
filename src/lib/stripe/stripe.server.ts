// Server-only Stripe client. Reads STRIPE_SECRET_KEY at call time; never import from client code.
import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Admin = SupabaseClient<Database>;

/** Pinned so Stripe payload shapes never change underneath fulfilment. */
export const STRIPE_API_VERSION = "2026-09-30.endive" as const;

let cached: { key: string; client: Stripe } | null = null;
export function stripeClient() {
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) throw new Error("Stripe is not configured");
  if (cached?.key === key) return cached.client;
  const client = new Stripe(key, { apiVersion: STRIPE_API_VERSION, httpClient: Stripe.createFetchHttpClient(), maxNetworkRetries: 2, appInfo: { name: "HBT Portal" } });
  cached = { key, client };
  return client;
}

export const stripeMode = () => ((process.env["STRIPE_SECRET_KEY"] ?? "").includes("_live_") ? "live" : "test");

/** Verifies the Stripe-Signature header against STRIPE_WEBHOOK_SECRET (Web Crypto; workerd-safe). */
export async function verifyStripeEvent(body: string, signature: string | null) {
  const secret = process.env["STRIPE_WEBHOOK_SECRET"];
  if (!secret) throw new Error("Webhook secret not configured");
  if (!signature) throw new Error("Missing signature");
  return Stripe.webhooks.constructEventAsync(body, signature, secret, 300, Stripe.createSubtleCryptoProvider());
}

/** One Stripe Customer per member; created on first checkout and stored on the profile. */
export async function ensureCustomer(admin: Admin, stripe: Stripe, orgId: string, userId: string) {
  const [{ data: p }, { data: m }] = await Promise.all([
    admin.from("profiles").select("email, first_name, last_name, stripe_customer_id").eq("id", userId).single(),
    admin.from("org_members").select("ghl_contact_id").eq("org_id", orgId).eq("user_id", userId).maybeSingle(),
  ]);
  if (!p) throw new Error("Profile not found");
  if (p.stripe_customer_id) return { customerId: p.stripe_customer_id, email: p.email };
  const name = [p.first_name, p.last_name].filter(Boolean).join(" ") || undefined;
  const c = await stripe.customers.create(
    { email: p.email, ...(name ? { name } : {}), metadata: { member_id: userId, ghl_contact_id: m?.ghl_contact_id ?? "" } },
    { idempotencyKey: `customer:${userId}` },
  );
  await admin.from("profiles").update({ stripe_customer_id: c.id }).eq("id", userId).is("stripe_customer_id", null);
  const { data: again } = await admin.from("profiles").select("stripe_customer_id").eq("id", userId).single();
  return { customerId: again?.stripe_customer_id ?? c.id, email: p.email };
}

export const stripeDashboardUrl = (kind: "payments" | "subscriptions" | "checkout/sessions", id: string) =>
  `https://dashboard.stripe.com/${stripeMode() === "test" ? "test/" : ""}${kind}/${id}`;
