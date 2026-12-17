import { createFileRoute } from "@tanstack/react-router";

/**
 * GHL appointment events (native webhook or workflow Custom Webhook).
 * Upserts the local `sessions` mirror. Scheduling metadata only, notes are never read or stored.
 */
export const Route = createFileRoute("/api/public/ghl/appointments")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const start = Date.now();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const svc = await import("@/lib/ghl/service.server");
        const { normalizeAppointment } = await import("@/lib/ghl/client.server");
        const read = await svc.readInbound(request, supabaseAdmin, "ghl-appointments");
        if ("error" in read) return read.error;
        const orgId = await svc.getHbtOrgId(supabaseAdmin);
        const denied = await svc.verifySecret(request, supabaseAdmin, orgId);
        if (denied) return denied;

        const a = normalizeAppointment(read.raw);
        const log = (status: "success" | "error" | "skipped", error: string | null, code: number) =>
          svc.logIntegration(supabaseAdmin, { org_id: orgId, direction: "inbound", type: `appointment_${a?.status ?? "unknown"}`, email: a?.email ?? null, status, http_status: code, error, duration_ms: Date.now() - start });
        if (!a) {
          await log("error", "Missing appointment id", 400);
          return svc.jres({ ok: false, error: "Missing appointment id" }, 400);
        }
        if (a.eventId) {
          const { error: dup } = await supabaseAdmin.from("webhook_receipts").insert({ org_id: orgId, event_id: `appt:${a.eventId}` });
          if (dup) {
            await log("skipped", "Duplicate event", 200);
            return svc.jres({ ok: true, duplicate: true });
          }
        }
        try {
          const r = await svc.upsertSession(supabaseAdmin, orgId, a);
          await log("success", r.memberMatched ? null : "No matching member", 200);
          return svc.jres({ ok: true, session_id: r.sessionId, status: a.status, member_matched: r.memberMatched });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Failed";
          await log("error", msg, 422);
          return svc.jres({ ok: false, error: msg }, 422);
        }
      },
    },
  },
});
