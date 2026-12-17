import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { HBT_ORG_SLUG } from "@/lib/hbt";

export type Admin = SupabaseClient<Database>;

export type WidgetSettings = {
  orgId: string;
  enabled: boolean;
  publicKey: string;
  allowedDomains: string[];
  freeQuestions: number;
  identifiedDailyLimit: number;
  globalDailyCap: number;
  leadTag: string;
  fullPageUrl: string;
};

/** Loads the HBT org and its widget settings. */
export async function loadWidget(admin: Admin): Promise<WidgetSettings | null> {
  const { data: org } = await admin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) return null;
  const { data: s } = await admin.from("guide_widget_settings").select("*").eq("org_id", org.id).maybeSingle();
  if (!s) return null;
  return {
    orgId: org.id,
    enabled: s.enabled,
    publicKey: s.public_key,
    allowedDomains: s.allowed_domains ?? [],
    freeQuestions: s.free_questions,
    identifiedDailyLimit: s.identified_daily_limit,
    globalDailyCap: s.global_daily_cap,
    leadTag: s.lead_tag,
    fullPageUrl: s.full_page_url,
  };
}

/** Validates the widget key (not a secret, a public identifier) and the Origin against the allowed domain list. Returns the allowed origin or null. */
export function verifyWidgetCaller(settings: WidgetSettings, request: Request, key: string | null | undefined): string | null {
  if (!settings.enabled) return null;
  if (!key || key !== settings.publicKey) return null;
  const origin = request.headers.get("origin");
  if (!origin) return null;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
  const ok = settings.allowedDomains.some((d) => {
    const domain = d.toLowerCase().trim();
    return host === domain || host.endsWith(`.${domain}`);
  });
  return ok ? origin : null;
}

/** Widget key from the query string (always present) or a parsed body field. */
export function widgetKey(request: Request, bodyKey?: string | null) {
  return new URL(request.url).searchParams.get("key") ?? bodyKey ?? null;
}

export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    ...(origin ? { "access-control-allow-origin": origin, vary: "Origin" } : {}),
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  };
}

export function jres(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...corsHeaders(origin) } });
}

export function optionsResponse(origin: string | null) {
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export function requestIp(request: Request) {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

export async function ipHash(ip: string) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(`guide-ip:${ip}`).digest("hex").slice(0, 24);
}

export function newToken() {
  return crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

export const SIGNUP_BASE = "/signup";
export const BOOK_CALL_URL = "https://healingbrokentrust.com/speak-with-someone-now";
