import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

type Admin = SupabaseClient<Database>;

/** Request metadata for the audit log. Never includes URLs, bodies or tokens. */
export async function requestMeta() {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const r = getRequest();
    const ip = r.headers.get("cf-connecting-ip") ?? r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    return { ip, user_agent: r.headers.get("user-agent")?.slice(0, 300) ?? null };
  } catch {
    return { ip: null, user_agent: null };
  }
}

export async function hbtOrgId(admin: Admin) {
  const { data } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
  return data!.id;
}

export async function roleOf(admin: Admin, userId: string | null) {
  if (!userId) return "anonymous";
  const { data } = await admin.rpc("audit_role", { _uid: userId });
  return (data as string) ?? "member";
}

/** Append-only audit entry. Record type + id only, never content. */
export async function audit(
  admin: Admin,
  e: { actorId: string | null; action: string; recordType?: string | null | undefined; recordId?: string | null | undefined; meta?: Record<string, unknown> },
) {
  const [m, role, org] = await Promise.all([requestMeta(), roleOf(admin, e.actorId), hbtOrgId(admin)]);
  await admin.from("audit_log").insert({
    org_id: org, actor_id: e.actorId, actor_role: role, action: e.action,
    record_type: e.recordType ?? null, record_id: e.recordId ?? null, meta: (e.meta ?? {}) as NonNullable<Json>, ...m,
  });
}

/** Progressive lockout: 5 failures → 1 min, doubling each further failure, max 60 min. */
export function lockoutMinutes(failures: number) {
  if (failures < 5) return 0;
  return Math.min(60, 2 ** (failures - 5));
}

export async function sha256(s: string) {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(s).digest("hex");
}

/** Per-IP ceiling: this many failures (any accounts) within the window locks that IP. */
export const IP_LIMIT = 30;
export const IP_WINDOW_MIN = 15;

export async function throttleKeys(ip: string | null, email: string) {
  const ipH = (await sha256(`ip:${ip ?? "unknown"}`)).slice(0, 24);
  const emH = (await sha256(`em:${email.toLowerCase()}`)).slice(0, 24);
  return { pair: `pair:${ipH}:${emH}`, ip: `ip:${ipH}` };
}

/** Seconds until this IP may try this account again (0 = allowed). An unrelated IP is never affected. */
export async function throttleCheck(admin: Admin, ip: string | null, email: string) {
  const k = await throttleKeys(ip, email);
  const { data } = await admin.from("auth_throttle").select("locked_until").in("key", [k.pair, k.ip]);
  const until = Math.max(0, ...(data ?? []).map((r) => (r.locked_until ? new Date(r.locked_until).getTime() : 0)));
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

export async function throttleFail(admin: Admin, ip: string | null, email: string) {
  const k = await throttleKeys(ip, email);
  const now = Date.now();
  const { data: rows } = await admin.from("auth_throttle").select("key, failures, window_start").in("key", [k.pair, k.ip]);
  const get = (key: string) => rows?.find((r) => r.key === key);
  const pairFailures = (get(k.pair)?.failures ?? 0) + 1;
  const ipRow = get(k.ip);
  const ipFresh = !ipRow || now - new Date(ipRow.window_start).getTime() > IP_WINDOW_MIN * 60e3;
  const ipFailures = ipFresh ? 1 : ipRow.failures + 1;
  const pairMins = lockoutMinutes(pairFailures);
  const iso = (ms: number) => new Date(ms).toISOString();
  await admin.from("auth_throttle").upsert([
    { key: k.pair, failures: pairFailures, window_start: iso(now), locked_until: pairMins ? iso(now + pairMins * 60e3) : null, updated_at: iso(now) },
    { key: k.ip, failures: ipFailures, window_start: ipFresh ? iso(now) : ipRow.window_start, locked_until: ipFailures >= IP_LIMIT ? iso(now + IP_WINDOW_MIN * 60e3) : null, updated_at: iso(now) },
  ]);
  return { failures: pairFailures, lockedSeconds: await throttleCheck(admin, ip, email) };
}

export async function throttleClear(admin: Admin, ip: string | null, email: string) {
  const k = await throttleKeys(ip, email);
  await admin.from("auth_throttle").delete().eq("key", k.pair);
}

export async function isStaff(admin: Admin, userId: string) {
  const r = await roleOf(admin, userId);
  return r === "admin" || r === "partner";
}
