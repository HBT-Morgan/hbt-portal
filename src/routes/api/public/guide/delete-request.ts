import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ipHash, jres, loadWidget, optionsResponse, requestIp, verifyWidgetCaller, widgetKey } from "@/lib/guide/widget.server";

const bodySchema = z.object({ key: z.string().max(80), email: z.string().trim().toLowerCase().email().max(255) });

/** Visitor data-deletion request from the widget footer. Creates the same admin task members use. */
export const Route = createFileRoute("/api/public/guide/delete-request")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        return optionsResponse(settings ? verifyWidgetCaller(settings, request, widgetKey(request)) : null);
      },
      POST: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        if (!settings) return jres({ error: "unavailable" }, 503);
        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return jres({ error: "invalid" }, 400);
        const origin = verifyWidgetCaller(settings, request, widgetKey(request, parsed.data.key));
        if (!origin) return jres({ error: "forbidden" }, 403);
        const hash = await ipHash(requestIp(request));
        const { data: ok } = await supabaseAdmin.rpc("hit_rate_limit", { _key: `guide-del:${hash}`, _limit: 5, _window_seconds: 3600 });
        if (!ok) return jres({ error: "rate_limited" }, 429, origin);

        const email = parsed.data.email;
        const { data: visitor } = await supabaseAdmin.from("guide_visitors").select("id").eq("org_id", settings.orgId).eq("email", email).maybeSingle();
        if (visitor) {
          const { data: open } = await supabaseAdmin.from("deletion_requests").select("id").eq("org_id", settings.orgId).eq("visitor_id", visitor.id).eq("status", "pending").maybeSingle();
          if (!open) {
            await supabaseAdmin.from("deletion_requests").insert({ org_id: settings.orgId, visitor_id: visitor.id, visitor_email: email });
            const { audit } = await import("@/lib/security.server");
            await audit(supabaseAdmin, { actorId: null, action: "data.deletion_requested", recordType: "guide_visitors", recordId: visitor.id });
          }
        }
        // Same response whether or not the email exists, no enumeration.
        return jres({ ok: true }, 200, origin);
      },
    },
  },
});
