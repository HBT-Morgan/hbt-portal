import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

type Ctx = { supabase: any; userId: string };

async function ctxFor(context: Ctx, requireAdmin: boolean) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const [{ data: isAdmin }, { data: isMember }] = await Promise.all([
    context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id }),
    context.supabase.rpc("is_org_member", { _uid: context.userId, _org: org.id }),
  ]);
  if (requireAdmin ? !isAdmin : !isAdmin && !isMember) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const core = await import("./booking.server");
  return { orgId: org.id as string, admin: supabaseAdmin, core, isAdmin: !!isAdmin };
}

/** Turns booking errors into a friendly result instead of a crash. */
async function run<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; code: string; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const code = (e as { code?: string }).code ?? "ERROR";
    return { ok: false, code, error: e instanceof Error && code !== "ERROR" ? e.message : "Something went wrong. Please try again." };
  }
}

const iso = z.string().datetime({ offset: true });

export const listSlots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ therapistId: z.string().uuid(), sessionTypeId: z.string().uuid().nullish(), from: iso, to: iso, asAdmin: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, core, isAdmin } = await ctxFor(context, !!data.asAdmin);
    return run(() => core.listSlotsCore(admin, data.therapistId, new Date(data.from), new Date(data.to), { asAdmin: !!data.asAdmin && isAdmin, sessionTypeId: data.sessionTypeId ?? null }));
  });

export const bookSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ therapistId: z.string().uuid(), sessionTypeId: z.string().uuid().nullish(), startsAt: iso, forUserId: z.string().uuid().optional(), useCredit: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin, core } = await ctxFor(context, !!data.forUserId);
    if (data.forUserId) {
      const { data: m } = await admin.from("org_members").select("user_id").eq("org_id", orgId).eq("user_id", data.forUserId).maybeSingle();
      if (!m) return { ok: false as const, code: "NOT_FOUND", error: "Client not found" };
    }
    return run(() => core.bookCore(admin, { orgId, userId: data.forUserId ?? context.userId, therapistId: data.therapistId, sessionTypeId: data.sessionTypeId ?? null, startsAt: data.startsAt, consume: data.forUserId ? data.useCredit !== false : true, asAdmin: !!data.forUserId }));
  });

export const rescheduleSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.string().uuid(), startsAt: iso, asAdmin: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, core } = await ctxFor(context, !!data.asAdmin);
    return run(() => core.rescheduleCore(admin, { sessionId: data.sessionId, userId: context.userId, startsAt: data.startsAt, asAdmin: !!data.asAdmin }));
  });

export const cancelSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.string().uuid(), asAdmin: z.boolean().optional(), refund: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, core } = await ctxFor(context, !!data.asAdmin);
    return run(() => core.cancelCore(admin, { sessionId: data.sessionId, userId: context.userId, asAdmin: !!data.asAdmin, ...(data.refund !== undefined ? { refund: data.refund } : {}) }));
  });

/** Admin → To schedule: book one owed session as one or more appointments. */
export const scheduleTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ taskId: z.string().uuid(), appointments: z.array(z.object({ startsAt: iso, endsAt: iso })).min(1).max(10) }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, core } = await ctxFor(context, true);
    return run(() => core.scheduleTaskCore(admin, data));
  });
