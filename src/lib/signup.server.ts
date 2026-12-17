import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { normalizeUsPhone } from "./phone";

type Admin = SupabaseClient<Database>;

export type SignupGate = { allowed: boolean; disabled?: boolean; rate?: boolean; bot?: boolean };

/** Public sign-up gate: honeypot, admin toggle, and per-IP + per-email rate limits. Failing checks still count toward the limit. */
export async function signupAllowed(admin: Admin, opts: { email: string; ip: string | null; honeypot?: string | undefined }): Promise<SignupGate> {
  if (opts.honeypot?.trim()) return { allowed: false, bot: true };
  const { hbtOrgId, sha256 } = await import("./security.server");
  const org = await hbtOrgId(admin);
  const { data: s } = await admin.from("security_settings").select("allow_public_signup").eq("org_id", org).maybeSingle();
  if (s && !s.allow_public_signup) return { allowed: false, disabled: true };
  const ipH = (await sha256(`signup-ip:${opts.ip ?? "unknown"}`)).slice(0, 24);
  const emH = (await sha256(`signup-em:${opts.email.toLowerCase()}`)).slice(0, 24);
  const { data: ipOk } = await admin.rpc("hit_rate_limit", { _key: `su-ip:${ipH}`, _limit: 10, _window_seconds: 3600 });
  const { data: emOk } = await admin.rpc("hit_rate_limit", { _key: `su-em:${emH}`, _limit: 3, _window_seconds: 3600 });
  if (!ipOk || !emOk) return { allowed: false, rate: true };
  return { allowed: true };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * First-visit provisioning for a self-serve account: profile + free HBT membership,
 * GHL contact sync and the one-time portal_signup event. Idempotent, members who
 * were provisioned by an admin or the webhook already have a membership row.
 */
export async function ensureSelfServeMember(admin: Admin, orgId: string, userId: string, sourceTag = "source: portal signup"): Promise<boolean> {
  const { data: existing } = await admin.from("org_members").select("id").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  const { linkWebsiteHistory } = await import("./guide/history.server");
  if (existing) { await linkWebsiteHistory(admin, userId); return false; }
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const email = (u?.user?.email ?? "").toLowerCase();
  if (!u?.user || !email) throw new Error("Account not found");
  const profile = await admin.from("profiles").upsert({ id: userId, email, first_name: str(meta["first_name"]), last_name: str(meta["last_name"]), phone: normalizeUsPhone(str(meta["phone"])) }, { onConflict: "id" });
  if (profile.error) throw new Error("Could not provision profile");
  const membership = await admin.from("org_members").upsert({ org_id: orgId, user_id: userId, role: "member" }, { onConflict: "org_id,user_id", ignoreDuplicates: true });
  if (membership.error) throw new Error("Could not provision membership");
  const { audit } = await import("./security.server");
  await audit(admin, { actorId: userId, action: "auth.sign_up" });
  const svc = await import("./ghl/service.server");
  await svc.queueContactSync(admin, orgId, userId, sourceTag);
  await svc.enqueue(admin, orgId, userId, "portal_signup", {}, `signup:${userId}`);
  // Link any website-widget visitor history for this email (kept separate from member threads).
  await linkWebsiteHistory(admin, userId);
  return true;
}
