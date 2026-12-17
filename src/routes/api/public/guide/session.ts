import { createFileRoute } from "@tanstack/react-router";
import { publicSourceTitle, publicSourceUrl } from "@/lib/guide/answer-policy";
import { z } from "zod";
import { recordGuideFailure } from "@/lib/guide/health.server";
import { ipHash, jres, loadWidget, newToken, optionsResponse, requestIp, verifyWidgetCaller, widgetKey } from "@/lib/guide/widget.server";

const bodySchema = z.object({ key: z.string().max(80), token: z.string().max(80).nullish() });

/** Creates or resumes an anonymous Healing Guide widget session. The widget key is a public identifier, not a secret. */
export const Route = createFileRoute("/api/public/guide/session")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        const origin = settings ? verifyWidgetCaller(settings, request, widgetKey(request)) : null;
        return optionsResponse(origin);
      },
      POST: async ({ request }) => {
        try { return await start(request); } catch (e) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const settings = await loadWidget(supabaseAdmin).catch(() => null);
          const origin = settings ? verifyWidgetCaller(settings, request, widgetKey(request)) : null;
          if (settings) await recordGuideFailure(supabaseAdmin, settings.orgId, "website", e);
          return jres({ error: "outage" }, 503, origin);
        }
      },
    },
  },
});

async function start(request: Request): Promise<Response> {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        if (!settings) return jres({ error: "unavailable" }, 503);
        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return jres({ error: "invalid" }, 400);
        const origin = verifyWidgetCaller(settings, request, parsed.data.key);
        if (!origin) return blocked(supabaseAdmin, settings, request, parsed.data.key);
        const ip = requestIp(request);
        const hash = await ipHash(ip);
        const { data: ipOk } = await supabaseAdmin.rpc("hit_rate_limit", { _key: `guide-sess-ip:${hash}`, _limit: 30, _window_seconds: 3600 });
        if (!ipOk) return jres({ error: "rate_limited" }, 429, origin);

        let session = null as null | { id: string; token: string; visitor_id: string | null; question_count: number };
        if (parsed.data.token) {
          const { data } = await supabaseAdmin.from("guide_sessions").select("id, token, visitor_id, question_count").eq("org_id", settings.orgId).eq("token", parsed.data.token).maybeSingle();
          session = data;
        }
        if (!session) {
          const domain = new URL(origin).hostname;
          const { data, error } = await supabaseAdmin.from("guide_sessions").insert({ org_id: settings.orgId, token: newToken(), domain, ip_hash: hash }).select("id, token, visitor_id, question_count").single();
          if (error || !data) throw new Error(`Could not start a website conversation: ${error?.message ?? "no row"}`);
          session = data;
        } else {
          await supabaseAdmin.from("guide_sessions").update({ updated_at: new Date().toISOString() }).eq("id", session.id);
        }
        const { data: name } = await supabaseAdmin.from("mend_settings").select("display_name, tagline").eq("org_id", settings.orgId).maybeSingle();
        const { data: messages } = await supabaseAdmin.from("guide_messages").select("id, role, content, sources, created_at, handoff").eq("session_id", session.id).order("created_at").limit(50);
        let visitor = null as null | { first_name: string | null; email: string };
        if (session.visitor_id) {
          const { data: v } = await supabaseAdmin.from("guide_visitors").select("first_name, email").eq("id", session.visitor_id).maybeSingle();
          visitor = v;
          if (v) await supabaseAdmin.from("guide_visitors").update({ last_seen_at: new Date().toISOString() }).eq("id", session.visitor_id);
        }
        return jres({
          token: session.token,
          name: name?.display_name ?? "Healing Guide",
          tagline: name?.tagline ?? "A steady guide through healing",
          freeQuestions: settings.freeQuestions,
          questionsUsed: session.question_count,
          identified: !!session.visitor_id,
          visitor,
          fullPageUrl: settings.fullPageUrl,
          messages: (messages ?? []).map((m) => ({ ...m, sources: (Array.isArray(m.sources) ? m.sources : []).flatMap((value) => {
            if (!value || typeof value !== "object" || Array.isArray(value) || value["locked"] || value["type"] === "programs" || typeof value["title"] !== "string" || /Programs\s*&\s*portal/i.test(value["title"])) return [];
            return [{ ...value, title: publicSourceTitle(value["title"]), url: publicSourceUrl(typeof value["url"] === "string" ? value["url"] : null) }];
          }) })),
        }, 200, origin);
}

/**
 * The page's address isn't on the allowed list (or the key is wrong). The reply carries CORS for that
 * origin only so the widget can show a clear message; it contains no data. Logged once an hour per host.
 */
async function blocked(admin: Parameters<typeof loadWidget>[0], settings: NonNullable<Awaited<ReturnType<typeof loadWidget>>>, request: Request, key: string) {
  const rawOrigin = request.headers.get("origin");
  let host = "unknown";
  try { if (rawOrigin) host = new URL(rawOrigin).hostname; } catch { /* ignore */ }
  const reason = !settings.enabled ? "The website widget is turned off" : key !== settings.publicKey ? `Widget key on ${host} does not match` : `Website ${host} is not on the allowed domains list`;
  const { data: first } = await admin.rpc("hit_rate_limit", { _key: `guide-blocked:${host}`, _limit: 1, _window_seconds: 3600 });
  if (first) await admin.from("integration_logs").insert({ org_id: settings.orgId, direction: "inbound", type: "healing_guide_website", status: "error", http_status: 403, error: reason });
  const headers: Record<string, string> = { "content-type": "application/json", "cache-control": "no-store", vary: "Origin" };
  if (rawOrigin && /^https?:\/\/[^/]+$/.test(rawOrigin)) headers["access-control-allow-origin"] = rawOrigin;
  return new Response(JSON.stringify({ error: "not_allowed" }), { status: 403, headers });
}
