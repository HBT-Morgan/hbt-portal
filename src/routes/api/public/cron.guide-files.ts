import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { HBT_ORG_SLUG } from "@/lib/hbt";

export const Route = createFileRoute("/api/public/cron/guide-files")({
  server: { handlers: { POST: async ({ request }) => {
    const denied = await authenticateCronRequest(request);
    if (denied) return denied;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
    if (!org) return Response.json({ ok: false }, { status: 404 });
    const { processPendingFiles } = await import("@/lib/mend/jobs.server");
    try { return Response.json({ ok: true, ...await processPendingFiles(supabaseAdmin, org.id) }); }
    catch (e) { console.error("Guide queue failed", e instanceof Error ? e.message : "Unknown error"); return Response.json({ ok: false }, { status: 500 }); }
  } } },
});