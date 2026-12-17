import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Manual/external trigger for Healing Guide retention. The daily run is scheduled in the database. Bearer LOVABLE_CRON_SECRET. */
export const Route = createFileRoute("/api/public/cron/mend-retention")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("run_mend_retention_job", { _trigger: "endpoint" });
        if (error) return Response.json({ ok: false }, { status: 500 });
        return Response.json({ ok: true, deleted: data ?? 0 });
      },
    },
  },
});
