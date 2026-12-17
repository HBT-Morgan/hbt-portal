import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { normalizeUsPhone, PHONE_REQUIRED_MESSAGE } from "@/lib/phone";
import { ipHash, jres, loadWidget, optionsResponse, requestIp, verifyWidgetCaller, widgetKey } from "@/lib/guide/widget.server";

const bodySchema = z.object({
  key: z.string().max(80),
  token: z.string().min(10).max(80),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80).nullish(),
  email: z.string().trim().toLowerCase().email().max(255),
  phone: z.string().trim().max(20).transform((v, ctx) => { const n = normalizeUsPhone(v); if (!n) { ctx.addIssue({ code: "custom", message: PHONE_REQUIRED_MESSAGE }); return z.NEVER; } return n; }),
  consent: z.literal(true),
  company: z.string().max(120).nullish(), // honeypot, real visitors never fill it
  utm: z.record(z.string(), z.string().max(200)).nullish(),
  landingPage: z.string().max(500).nullish(),
});

/** Lead gate: stores the visitor, links the session, syncs GHL and queues the lead event. */
export const Route = createFileRoute("/api/public/guide/gate")({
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
        if (!parsed.success) return jres({ error: parsed.error.issues.some((i) => i.path[0] === "phone") ? "phone" : "invalid" }, 400);
        const origin = verifyWidgetCaller(settings, request, widgetKey(request, parsed.data.key));
        if (!origin) return jres({ error: "forbidden" }, 403);
        const d = parsed.data;
        if (d.company?.trim()) return jres({ ok: true }, 200, origin); // honeypot: pretend success, store nothing

        const hash = await ipHash(requestIp(request));
        const { sha256 } = await import("@/lib/security.server");
        const emHash = (await sha256(`guide-em:${d.email}`)).slice(0, 24);
        const limits: [string, number, number][] = [
          [`guide-gate-ip:${hash}`, 10, 3600],
          [`guide-gate-em:${emHash}`, 3, 3600],
        ];
        for (const [key, limit, window] of limits) {
          const { data: ok } = await supabaseAdmin.rpc("hit_rate_limit", { _key: key, _limit: limit, _window_seconds: window });
          if (!ok) return jres({ error: "rate_limited" }, 429, origin);
        }

        const { data: session } = await supabaseAdmin.from("guide_sessions").select("id, visitor_id").eq("org_id", settings.orgId).eq("token", d.token).maybeSingle();
        if (!session) return jres({ error: "session_not_found" }, 404, origin);

        const now = new Date().toISOString();
        const { data: existing } = await supabaseAdmin.from("guide_visitors").select("id").eq("org_id", settings.orgId).eq("email", d.email).maybeSingle();
        let visitorId: string;
        if (existing) {
          visitorId = existing.id;
          await supabaseAdmin.from("guide_visitors").update({ first_name: d.firstName, last_name: d.lastName ?? null, phone: d.phone, last_seen_at: now, ...(d.utm ? { utm: d.utm } : {}), ...(d.landingPage ? { landing_page: d.landingPage } : {}) }).eq("id", visitorId);
        } else {
          const { data: created, error } = await supabaseAdmin.from("guide_visitors").insert({ org_id: settings.orgId, email: d.email, first_name: d.firstName, last_name: d.lastName ?? null, phone: d.phone, consent_at: now, utm: d.utm ?? {}, landing_page: d.landingPage ?? null }).select("id").single();
          if (error || !created) return jres({ error: "unavailable" }, 500, origin);
          visitorId = created.id;
        }
        await supabaseAdmin.from("guide_sessions").update({ visitor_id: visitorId, updated_at: now }).eq("id", session.id);

        // GHL lead: queued for the outbox worker, this endpoint never calls GHL directly.
        await supabaseAdmin.rpc("enqueue_ghl_event", {
          _org: settings.orgId,
          _user: null as never,
          _event: "website_lead_captured",
          _payload: { email: d.email, first_name: d.firstName, last_name: d.lastName ?? null, phone: d.phone, visitor_id: visitorId, tag: settings.leadTag, source_tag: "source: healing guide widget" } as never,
          _dedupe: `guide-lead:${visitorId}` as never,
        });
        const { audit } = await import("@/lib/security.server");
        await audit(supabaseAdmin, { actorId: null, action: "guide.lead_captured", recordType: "guide_visitors", recordId: visitorId });
        return jres({ ok: true, dailyLimit: settings.identifiedDailyLimit }, 200, origin);
      },
    },
  },
});
