import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const contact = {
  ghl_contact_id: z.string().trim().max(100).optional().nullable(),
  email: z.string().trim().email().max(255),
  first_name: z.string().trim().max(100).optional().nullable(),
  last_name: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  action: z.enum(["grant_access", "remove_access"]),
};
const v2Schema = z.object({
  ...contact,
  organization_identifier: z.string().optional().nullable(),
  product_identifier: z.string().trim().min(1).max(100),
  session_credits: z.coerce.number().int().min(0).max(1000).optional().nullable(),
  event_id: z.string().trim().min(1).max(200).optional().nullable(),
  /** Dollars paid per session (e.g. 470). Optional: derived from quantity when absent. */
  unit_price: z.coerce.number().min(0).max(100000).optional().nullable(),
});
const legacySchema = z.object({
  ...contact,
  organization_identifier: z.string().trim().min(1).max(100).optional().nullable(),
  course_identifier: z.string().trim().min(1).max(100),
});

/**
 * GoHighLevel access webhook.
 * v2: `product_identifier` grants/revokes a product entitlement (HBT org, idempotent, optional event_id dedupe).
 * Legacy: `course_identifier` grants/revokes a course enrollment exactly as before.
 * Auth: `x-webhook-secret` (constant-time), rate limited, 64KB cap.
 */
export const Route = createFileRoute("/api/public/ghl/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const start = Date.now();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { upsertMember, setEnrollment } = await import("@/lib/members.server");
        const svc = await import("@/lib/ghl/service.server");
        const { jres } = svc;

        const read = await svc.readInbound(request, supabaseAdmin, "ghl-webhook");
        if ("error" in read) return read.error;
        const raw = read.raw;
        const hbtId = await svc.getHbtOrgId(supabaseAdmin);

        // ---------- v2 (product) ----------
        if (raw["product_identifier"] !== undefined) {
          const denied = await svc.verifySecret(request, supabaseAdmin, hbtId);
          if (denied) return denied;
          const parsed = v2Schema.safeParse(raw);
          const log = (status: "success" | "error" | "skipped", error: string | null, email?: string, code = 200) =>
            svc.logIntegration(supabaseAdmin, { org_id: hbtId, direction: "inbound", type: "webhook_product", email: email ?? null, status, http_status: code, error, duration_ms: Date.now() - start });
          if (!parsed.success) {
            await log("error", "Invalid payload", typeof raw["email"] === "string" ? raw["email"] : undefined, 400);
            return jres({ ok: false, error: "Invalid payload", issues: parsed.error.flatten() }, 400);
          }
          const p = parsed.data;
          if (p.event_id) {
            const { error: dup } = await supabaseAdmin.from("webhook_receipts").insert({ org_id: hbtId, event_id: p.event_id });
            if (dup) {
              await log("skipped", "Duplicate event_id", p.email);
              return jres({ ok: true, duplicate: true });
            }
          }
          const { data: product } = await supabaseAdmin.from("products").select("id, session_credits").eq("org_id", hbtId).eq("slug", p.product_identifier).maybeSingle();
          if (!product) {
            await log("error", `Unknown product ${p.product_identifier}`, p.email, 404);
            if (p.event_id) await supabaseAdmin.from("webhook_receipts").delete().eq("org_id", hbtId).eq("event_id", p.event_id);
            return jres({ ok: false, error: "Unknown product" }, 404);
          }
          try {
            const userId = await upsertMember(supabaseAdmin, { orgId: hbtId, email: p.email, firstName: p.first_name, lastName: p.last_name, phone: p.phone, ghlContactId: p.ghl_contact_id });
            const r = await svc.applyProductAccess(supabaseAdmin, {
              orgId: hbtId, userId, productId: product.id, productCredits: product.session_credits, action: p.action, credits: p.session_credits, source: "ghl", eventId: p.event_id, unitPriceCents: p.unit_price != null ? Math.round(p.unit_price * 100) : null,
            });
            if (!p.ghl_contact_id) await svc.queueContactSync(supabaseAdmin, hbtId, userId);
            await log("success", null, p.email);
            return jres({ ok: true, user_id: userId, changed: r.changed, credits_delta: r.creditDelta });
          } catch (e) {
            const msg = e instanceof Error ? e.message : "Failed";
            await log("error", msg, p.email, 500);
            if (p.event_id) await supabaseAdmin.from("webhook_receipts").delete().eq("org_id", hbtId).eq("event_id", p.event_id);
            return jres({ ok: false, error: msg }, 500);
          }
        }

        // ---------- legacy (course), unchanged behavior ----------
        const parsed = legacySchema.safeParse(raw);
        if (!parsed.success) return jres({ ok: false, error: "Invalid payload", issues: parsed.error.flatten() }, 400);
        const p = parsed.data;
        let orgId = hbtId;
        if (p.organization_identifier) {
          const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("slug", p.organization_identifier).maybeSingle();
          if (!org) return jres({ ok: false, error: "Unknown organization" }, 404);
          orgId = org.id;
        }
        const denied = await svc.verifySecret(request, supabaseAdmin, orgId);
        if (denied) return denied;

        const log = (status: string, message: string) =>
          Promise.all([
            supabaseAdmin.from("webhook_events").insert({ org_id: orgId, action: p.action, email: p.email, course_identifier: p.course_identifier, status, message, payload: raw as never }),
            svc.logIntegration(supabaseAdmin, { org_id: orgId, direction: "inbound", type: "webhook_course", email: p.email, status: status === "success" ? "success" : "error", http_status: status === "success" ? 200 : 404, error: status === "success" ? null : message, duration_ms: Date.now() - start }),
          ]);

        const { data: course } = await supabaseAdmin.from("courses").select("id").eq("org_id", orgId).eq("slug", p.course_identifier).maybeSingle();
        if (!course) {
          await log("error", "Unknown course");
          return jres({ ok: false, error: "Unknown course" }, 404);
        }
        try {
          const userId = await upsertMember(supabaseAdmin, { orgId, email: p.email, firstName: p.first_name, lastName: p.last_name, phone: p.phone, ghlContactId: p.ghl_contact_id });
          await setEnrollment(supabaseAdmin, { orgId, courseId: course.id, userId, status: p.action === "grant_access" ? "active" : "revoked", source: "ghl" });
          await log("success", p.action === "grant_access" ? "Access granted" : "Access removed");
          return jres({ ok: true, user_id: userId }, 200);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Failed";
          await log("error", msg);
          return jres({ ok: false, error: msg }, 500);
        }
      },
    },
  },
});
