// Healing Guide health: records real failures (never chat content) to the integrations activity log
// and to mend_settings so Admin → Healing Guide shows "The Guide is failing: <reason>".
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Admin = SupabaseClient<Database>;
export type GuideSurface = "website" | "portal";

/** Maps a raw error to a short admin-readable reason. Pure; exported for tests. */
export function guideFailureReason(e: unknown): string {
  const raw = (e instanceof Error ? e.message : typeof e === "string" ? e : "Unknown error").slice(0, 300);
  const status = (e as { status?: number; statusCode?: number } | null)?.status ?? (e as { statusCode?: number } | null)?.statusCode;
  if (status === 402 || /payment required|credits|402/i.test(raw)) return `AI credits are used up (402). Add credits to resume answers. ${raw}`.trim();
  if (status === 429 || /rate limit|429/i.test(raw)) return `AI service rate limit reached (429). ${raw}`.trim();
  if (/not configured|LOVABLE_API_KEY/i.test(raw)) return "The AI key is missing on the server.";
  if (/embedding/i.test(raw)) return `Searching the knowledge base failed: ${raw}`;
  return raw;
}

export async function recordGuideFailure(admin: Admin, orgId: string, surface: GuideSurface, e: unknown) {
  const reason = guideFailureReason(e);
  console.error(`Healing Guide ${surface} failure:`, reason);
  try {
    const at = new Date().toISOString();
    await admin.from("mend_settings").update({ guide_failure_at: at, guide_failure_reason: reason.slice(0, 500), guide_failure_surface: surface }).eq("org_id", orgId);
    await admin.from("integration_logs").insert({ org_id: orgId, direction: "outbound", type: `healing_guide_${surface}`, status: "error", error: reason.slice(0, 1000) });
  } catch (err) { console.error("could not record Guide failure", err); }
  return reason;
}

/** Marks a successful answer so the admin banner clears. Cheap single-row update. */
export async function recordGuideOk(admin: Admin, orgId: string) {
  try { await admin.from("mend_settings").update({ guide_ok_at: new Date().toISOString() }).eq("org_id", orgId); } catch { /* non-critical */ }
}

export { guideFailing } from "./health";

export const GUIDE_OUTAGE_MESSAGE = "The Healing Guide is having trouble right now. Please try again in a few minutes.";
