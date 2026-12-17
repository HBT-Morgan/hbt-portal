import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

async function adminContext(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: allowed } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id });
  if (!allowed) throw new Error("Forbidden");
  return org.id as string;
}

/** Admin: widget settings, aggregate stats (never conversation text) and the leads list. */
export const getGuideWidgetAdmin = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: settings }, { data: visitors }, { data: sessions }, { data: sources }] = await Promise.all([
    supabaseAdmin.from("guide_widget_settings").select("*").eq("org_id", orgId).maybeSingle(),
    supabaseAdmin.from("guide_visitors").select("id, email, first_name, last_name, consent_at, last_seen_at, utm, landing_page, ghl_contact_id, member_user_id").eq("org_id", orgId).order("created_at", { ascending: false }).limit(100),
    supabaseAdmin.from("guide_sessions").select("id, domain, visitor_id, question_count, created_at").eq("org_id", orgId),
    supabaseAdmin.from("guide_messages").select("sources").eq("org_id", orgId).eq("role", "assistant").limit(2000),
  ]);
  const all = visitors ?? [];
  const sessionsAll = sessions ?? [];
  const byDomain = new Map<string, number>();
  for (const s of sessionsAll) byDomain.set(s.domain ?? "unknown", (byDomain.get(s.domain ?? "unknown") ?? 0) + 1);
  const cited = new Map<string, number>();
  for (const m of sources ?? []) for (const c of (Array.isArray(m.sources) ? m.sources : []) as { title?: string }[]) {
    if (c?.title) cited.set(c.title, (cited.get(c.title) ?? 0) + 1);
  }
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400e3).toISOString();
  return {
    settings,
    stats: {
      sessions: sessionsAll.length,
      questions: sessionsAll.reduce((n, s) => n + s.question_count, 0),
      leads: all.length,
      conversions: all.filter((v) => v.member_user_id).length,
      activeLast30Days: sessionsAll.filter((s) => s.created_at >= thirtyDaysAgo).length,
      byDomain: [...byDomain.entries()].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count),
      topSources: [...cited.entries()].map(([title, count]) => ({ title, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    },
    leads: all,
  };
});

export const saveGuideWidgetSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({
  fullPageUrl: z.union([z.literal(""), z.string().url().refine((url) => new URL(url).protocol === "https:", "Use an HTTPS URL")]).optional(),
  enabled: z.boolean(),
  allowedDomains: z.array(z.string().trim().toLowerCase().min(3).max(120)).min(1).max(20),
  freeQuestions: z.number().int().min(0).max(50),
  identifiedDailyLimit: z.number().int().min(1).max(500),
  globalDailyCap: z.number().int().min(10).max(100000),
  leadTag: z.string().trim().min(1).max(120),
}).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("guide_widget_settings").update({
    ...(data.fullPageUrl !== undefined ? { full_page_url: data.fullPageUrl } : {}),
    enabled: data.enabled,
    allowed_domains: data.allowedDomains,
    free_questions: data.freeQuestions,
    identified_daily_limit: data.identifiedDailyLimit,
    global_daily_cap: data.globalDailyCap,
    lead_tag: data.leadTag,
    updated_at: new Date().toISOString(),
  }).eq("org_id", orgId);
  if (error) throw new Error(error.message);
  const { audit } = await import("@/lib/security.server");
  await audit(supabaseAdmin, { actorId: context.userId, action: "settings.change", recordType: "guide_widget_settings", recordId: orgId });
  return { ok: true };
});

export const regenerateGuideWidgetKey = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const key = crypto.randomUUID().replace(/-/g, "");
  const { error } = await supabaseAdmin.from("guide_widget_settings").update({ public_key: key, updated_at: new Date().toISOString() }).eq("org_id", orgId);
  if (error) throw new Error(error.message);
  const { audit } = await import("@/lib/security.server");
  await audit(supabaseAdmin, { actorId: context.userId, action: "settings.change", recordType: "guide_widget_settings", recordId: orgId, meta: { field: "public_key" } });
  return { key };
});

/** Admin: leads as CSV. Export is audit-logged with the row count. */
export const exportGuideLeadsCsv = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows } = await supabaseAdmin.from("guide_visitors").select("email, first_name, last_name, phone, consent_at, first_seen_at, last_seen_at, landing_page, utm, ghl_contact_id, member_user_id").eq("org_id", orgId).order("created_at");
  const esc = (v: unknown) => `"${String(typeof v === "object" && v !== null ? JSON.stringify(v) : v ?? "").replace(/"/g, '""')}"`;
  const header = "email,first_name,last_name,phone,consent_at,first_seen_at,last_seen_at,landing_page,utm,ghl_contact_id,signed_up";
  const body = (rows ?? []).map((r) => [r.email, r.first_name, r.last_name, r.phone, r.consent_at, r.first_seen_at, r.last_seen_at, r.landing_page, r.utm, r.ghl_contact_id, r.member_user_id ? "yes" : "no"].map(esc).join(","));
  const { audit } = await import("@/lib/security.server");
  await audit(supabaseAdmin, { actorId: context.userId, action: "export.csv", recordType: "guide_visitors", meta: { rows: body.length } });
  return [header, ...body].join("\n");
});

/** Member: their own website-widget conversations (linked by email at sign-up). */
export const getMyWebsiteConversations = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { linkWebsiteHistory } = await import("@/lib/guide/history.server");
  await linkWebsiteHistory(supabaseAdmin, context.userId);
  const { data: visitors } = await supabaseAdmin.from("guide_visitors").select("id").eq("member_user_id", context.userId);
  const ids = (visitors ?? []).map((v) => v.id);
  if (!ids.length) return [];
  const { data: sessions } = await supabaseAdmin.from("guide_sessions").select("id, created_at, updated_at").in("visitor_id", ids).order("updated_at", { ascending: false });
  if (!sessions?.length) return [];
  const { data: messages } = await supabaseAdmin.from("guide_messages").select("session_id, role, content, created_at").in("session_id", sessions.map((s) => s.id)).order("created_at");
  return sessions.map((s) => ({ ...s, messages: (messages ?? []).filter((m) => m.session_id === s.id).map((m) => ({ role: m.role, content: m.content, created_at: m.created_at })) }));
});

export const deleteMyWebsiteConversation = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ sessionId: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { linkWebsiteHistory } = await import("@/lib/guide/history.server");
  await linkWebsiteHistory(supabaseAdmin, context.userId);
  const { data: visitors } = await supabaseAdmin.from("guide_visitors").select("id").eq("member_user_id", context.userId);
  const ids = (visitors ?? []).map((v) => v.id);
  if (!ids.length) throw new Error("Conversation not found");
  const { error } = await supabaseAdmin.from("guide_sessions").delete().eq("id", data.sessionId).in("visitor_id", ids);
  if (error) throw new Error(error.message);
  const { audit } = await import("@/lib/security.server");
  await audit(supabaseAdmin, { actorId: context.userId, action: "mend.history_delete", recordType: "guide_sessions", recordId: data.sessionId });
  return { ok: true };
});
