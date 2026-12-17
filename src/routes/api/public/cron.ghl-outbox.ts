import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * GHL outbox processor. Woken by the database on every enqueue, plus an hourly retry sweep.
 * Auth: x-cron-token (database-held token, verified server-side) or Bearer LOVABLE_CRON_SECRET.
 */
export const Route = createFileRoute("/api/public/cron/ghl-outbox")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const token = request.headers.get("x-cron-token");
        if (token) {
          if (!/^[0-9a-f]{64}$/.test(token)) return new Response("Unauthorized", { status: 401 });
          const { data: ok } = await supabaseAdmin.rpc("verify_cron_token", { _name: "ghl_outbox", _token: token });
          if (!ok) return new Response("Unauthorized", { status: 401 });
        } else {
          const denied = await authenticateCronRequest(request);
          if (denied) return denied;
        }
        let trigger = "schedule";
        try { const b = (await request.json()) as { trigger?: unknown }; if (typeof b.trigger === "string") trigger = b.trigger.slice(0, 20); } catch { /* empty body */ }
        const { processOutbox } = await import("@/lib/ghl/service.server");
        try {
          const stats = await processOutbox(supabaseAdmin, { limit: 100 });
          await supabaseAdmin.rpc("record_job_run", { _job: "ghl_outbox", _ok: true, _result: stats, _trigger: trigger });
          return Response.json({ ok: true, ...stats });
        } catch (e) {
          await supabaseAdmin.rpc("record_job_run", { _job: "ghl_outbox", _ok: false, _result: { error: String((e as Error).message ?? e).slice(0, 200) }, _trigger: trigger });
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
