import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

/** Resolves the HBT org and verifies the caller administers it. Returns the service client. */
async function adminCtx(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: ok } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id });
  if (!ok) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const svc = await import("./service.server");
  return { orgId: org.id as string, admin: supabaseAdmin, svc };
}

/** Connection status. Never returns the token. */
export const getGhlStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { orgId, admin } = await adminCtx(context);
    const [{ data: c }, { count: pending }, { count: dead }] = await Promise.all([
      admin.from("ghl_connections").select("location_id, token_last4, connected_at, last_verified_at, last_verify_result").eq("org_id", orgId).maybeSingle(),
      admin.from("ghl_outbox").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "pending"),
      admin.from("ghl_outbox").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "dead"),
    ]);
    return {
      connected: !!c?.token_last4,
      locationId: c?.location_id ?? null,
      last4: c?.token_last4 ?? null,
      connectedAt: c?.connected_at ?? null,
      lastVerifiedAt: c?.last_verified_at ?? null,
      lastVerifyResult: (c?.last_verify_result ?? null) as Record<string, { ok: boolean; error?: string }> | null,
      pending: pending ?? 0,
      dead: dead ?? 0,
    };
  });

export const saveGhlConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ locationId: z.string().trim().min(5).max(64).regex(/^[A-Za-z0-9]+$/), token: z.string().trim().min(10).max(500).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { encryptToken } = await import("./crypto.server");
    const patch: { [k: string]: unknown; token_ciphertext?: string; token_last4?: string; connected_at?: string; last_verified_at?: null; last_verify_result?: null } = { org_id: orgId, location_id: data.locationId, updated_at: new Date().toISOString() };
    if (data.token) {
      patch.token_ciphertext = await encryptToken(data.token);
      patch.token_last4 = data.token.slice(-4);
      patch.connected_at = new Date().toISOString();
      patch.last_verified_at = null;
      patch.last_verify_result = null;
    }
    const { error } = await admin.from("ghl_connections").upsert(patch as never, { onConflict: "org_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const disconnectGhl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { orgId, admin } = await adminCtx(context);
    await admin.from("ghl_connections").update({ token_ciphertext: null, token_last4: null, connected_at: null, last_verified_at: null, last_verify_result: null }).eq("org_id", orgId);
    return { ok: true };
  });

/** Calls GHL for each scope area and records which work. */
export const testGhlConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { orgId, admin, svc } = await adminCtx(context);
    const ghl = await svc.clientFor(admin, orgId);
    if (!ghl) return { ok: false, error: "Not connected", checks: {} as Record<string, { ok: boolean; error?: string }> };
    const run = async (fn: () => Promise<unknown>) => {
      try { await fn(); return { ok: true }; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Failed" }; }
    };
    const checks = {
      location: await run(() => ghl.getLocation()),
      contacts: await run(() => ghl.listContacts(1)),
      calendars: await run(() => ghl.listCalendars()),
      users: await run(() => ghl.listUsers()),
      tags: await run(() => ghl.listTags()),
      customFields: await run(() => ghl.listCustomFields()),
    };
    const ok = checks.location.ok;
    await admin.from("ghl_connections").update({ last_verified_at: new Date().toISOString(), last_verify_result: checks as never }).eq("org_id", orgId);
    return { ok, checks, error: ok ? null : checks.location.error ?? "Failed" };
  });

/** Calendars and users from GHL, for therapist mapping next phase. */
export const listGhlDirectory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { orgId, admin, svc } = await adminCtx(context);
    const ghl = await svc.clientFor(admin, orgId);
    if (!ghl) return { connected: false, calendars: [], users: [], error: null as string | null };
    try {
      const [calendars, users] = await Promise.all([ghl.listCalendars(), ghl.listUsers()]);
      return {
        connected: true,
        calendars: calendars.map((c) => ({ id: c.id, name: c.name })),
        users: users.map((u) => ({ id: u.id, name: u.name ?? [u.firstName, u.lastName].filter(Boolean).join(" "), email: u.email ?? null })),
        error: null,
      };
    } catch (e) {
      return { connected: true, calendars: [], users: [], error: e instanceof Error ? e.message : "Failed" };
    }
  });

export const processOutboxNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).max(100).optional() }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { orgId, admin, svc } = await adminCtx(context);
    let ids = data.ids;
    if (ids) {
      const { data: own } = await admin.from("ghl_outbox").select("id").eq("org_id", orgId).in("id", ids);
      ids = (own ?? []).map((r) => r.id);
      await admin.from("ghl_outbox").update({ status: "pending", next_attempt_at: new Date().toISOString() }).in("id", ids).eq("status", "dead");
    }
    const stats = await svc.processOutbox(admin, ids ? { ids, limit: 50 } : { limit: 50 });
    await admin.rpc("record_job_run", { _job: "ghl_outbox", _ok: true, _result: stats, _trigger: "manual" });
    return stats;
  });

/** Refreshes a client's name/phone from GHL (find-or-create contact by email first). */
export const syncMemberFromGhl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin, svc } = await adminCtx(context);
    const { data: p } = await admin.from("profiles").select("email").eq("id", data.userId).maybeSingle();
    const ghl = await svc.clientFor(admin, orgId, { email: p?.email ?? null });
    if (!ghl) {
      await svc.queueContactSync(admin, orgId, data.userId);
      return { ok: false, error: "GoHighLevel is not connected yet. Sync queued." };
    }
    const id = await svc.ensureContact(admin, ghl, orgId, data.userId);
    const c = await ghl.getContact(id);
    const patch: { first_name?: string; last_name?: string; phone?: string } = {};
    if (c.firstName) patch.first_name = c.firstName;
    if (c.lastName) patch.last_name = c.lastName;
    if (c.phone) patch.phone = c.phone;
    if (Object.keys(patch).length) await admin.from("profiles").update(patch).eq("id", data.userId);
    return { ok: true, error: null, contactId: id };
  });

/** Create / update / disable the GHL calendar for one session type, or for all of a therapist's types. */
export const syncSessionTypeCalendars = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ typeId: z.string().uuid().optional(), therapistId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin, svc } = await adminCtx(context);
    const { syncTypeCalendar } = await import("./calendars.server");
    const q = admin.from("therapist_session_types").select("id, name").eq("org_id", orgId);
    const { data: types } = data.typeId ? await q.eq("id", data.typeId) : await q.eq("therapist_id", data.therapistId ?? "00000000-0000-0000-0000-000000000000");
    const ghl = await svc.clientFor(admin, orgId);
    const results: { name: string; action: string; error: string | null }[] = [];
    for (const t of types ?? []) {
      try { const r = await syncTypeCalendar(admin, ghl, t.id); results.push({ name: t.name, action: r.action, error: null }); }
      catch (e) { results.push({ name: t.name, action: "error", error: e instanceof Error ? e.message : "Failed" }); }
    }
    return { results };
  });
