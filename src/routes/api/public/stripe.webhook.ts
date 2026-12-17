import { createFileRoute } from "@tanstack/react-router";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/**
 * Stripe webhook. Signature verified with STRIPE_WEBHOOK_SECRET over the raw body before anything else;
 * idempotent on event.id via `stripe_events`. Fulfilment is the only path that grants anything paid.
 */
export const Route = createFileRoute("/api/public/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        if (body.length > 512 * 1024) return json({ error: "Payload too large" }, 413);
        const { verifyStripeEvent, stripeClient } = await import("@/lib/stripe/stripe.server");
        let event;
        try {
          event = await verifyStripeEvent(body, request.headers.get("stripe-signature"));
        } catch {
          return json({ error: "Invalid signature" }, 400);
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { ingestStripeEvent } = await import("@/lib/stripe/fulfil.server");
        let stripe = null;
        try { stripe = stripeClient(); } catch { /* fulfilment still works without enrichment */ }
        try {
          const r = await ingestStripeEvent(supabaseAdmin, event, { stripe });
          return json({ received: true, duplicate: r.duplicate });
        } catch (e) {
          console.error(`Stripe event ${event.id} (${event.type}) failed`, e);
          // Non-2xx so Stripe retries; the stored event stays "failed" and retryable from Admin → Payments.
          return json({ error: "Processing failed" }, 500);
        }
      },
    },
  },
});
