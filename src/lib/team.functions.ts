import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authDenial } from "./auth-denial";

/** Caller must be an admin in an MFA-verified (aal2) session: is_org_admin enforces both in the database. */
async function requireAdmin(ctx: { supabase: any; userId: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { hbtOrgId } = await import("./security.server");
  const org = await hbtOrgId(supabaseAdmin);
  const { data: ok } = await ctx.supabase.rpc("is_org_admin", { _uid: ctx.userId, _org: org });
  if (!ok) throw new Error("Forbidden");
  return { admin: supabaseAdmin, org };
}

function dbError(e: { message?: string } | null) {
  if (e) throw new Error(e.message ?? "Request failed");
}

export const listTeam = createServerFn({ method: "GET" })
  .middleware([authDenial, requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { admin, org } = await requireAdmin(context);
    const [{ data: rows }, { data: supers }, { data: members }] = await Promise.all([
      admin.from("admin_team").select("*").eq("org_id", org),
      admin.from("platform_admins").select("user_id, created_at"),
      admin.from("org_members").select("user_id, created_at").eq("org_id", org).eq("role", "client_admin"),
    ]);
    const team = new Map((rows ?? []).map((r) => [r.user_id, r]));
    const activeIds = new Set([...(supers ?? []).map((s) => s.user_id), ...(members ?? []).map((m) => m.user_id)]);
    const pending = (rows ?? []).filter((r) => r.status === "pending");
    const ids = [...new Set([...activeIds, ...pending.map((p) => p.user_id), ...(rows ?? []).map((r) => r.added_by).filter(Boolean) as string[]])];
    const { data: profiles } = ids.length ? await admin.from("profiles").select("id, email, first_name, last_name").in("id", ids) : { data: [] };
    const prof = new Map((profiles ?? []).map((p) => [p.id, p]));
    const name = (id: string | null) => {
      const p = id ? prof.get(id) : null;
      return p ? [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email : null;
    };
    const admins = await Promise.all([...activeIds].map(async (id) => {
      const [{ data: u }, { data: f }] = await Promise.all([admin.auth.admin.getUserById(id), admin.auth.admin.mfa.listFactors({ userId: id })]);
      const r = team.get(id);
      const sup = supers?.find((s) => s.user_id === id);
      return {
        userId: id, name: name(id) ?? "(no name)", email: prof.get(id)?.email ?? u?.user?.email ?? "",
        mfa: !!f?.factors?.some((x) => x.status === "verified"),
        lastSignIn: u?.user?.last_sign_in_at ?? null,
        addedAt: r?.added_at ?? sup?.created_at ?? members?.find((m) => m.user_id === id)?.created_at ?? null,
        addedBy: name(r?.added_by ?? null),
        owner: !!r?.is_owner,
        self: id === context.userId,
      };
    }));
    admins.sort((a, b) => Number(b.owner) - Number(a.owner) || a.name.localeCompare(b.name));
    return {
      admins,
      pending: pending.map((p) => ({
        userId: p.user_id, name: name(p.user_id) ?? "", email: prof.get(p.user_id)?.email ?? "",
        sentAt: p.last_sent_at, expiresAt: p.invite_expires_at, expired: !!p.invite_expires_at && new Date(p.invite_expires_at) < new Date(),
        addedBy: name(p.added_by),
      })),
    };
  });

export const inviteAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    email: z.string().trim().toLowerCase().email().max(255),
    redirectTo: z.string().url().max(300),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, org } = await requireAdmin(context);
    const { audit } = await import("./security.server");
    const { data: prof } = await admin.from("profiles").select("id").ilike("email", data.email).maybeSingle();
    let userId = prof?.id ?? null;
    if (userId) {
      const { error } = await admin.rpc("team_add_admin", { _actor: context.userId, _org: org, _target: userId, _pending: false });
      dbError(error);
      await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
      await audit(admin, { actorId: context.userId, action: "admin.promote", recordType: "profiles", recordId: userId });
      return { promoted: true };
    }
    // Rate limit + permission are checked in the database before an account is created.
    const { data: allowed } = await admin.rpc("team_is_admin", { _uid: context.userId });
    if (!allowed) throw new Error("Forbidden");
    const { data: created, error } = await admin.auth.admin.createUser({ email: data.email, email_confirm: true, user_metadata: { first_name: data.firstName, last_name: data.lastName } });
    if (error || !created.user) throw new Error(error?.message ?? "Could not create account");
    userId = created.user.id;
    await admin.from("profiles").upsert({ id: userId, email: data.email, first_name: data.firstName, last_name: data.lastName });
    const { error: e2 } = await admin.rpc("team_add_admin", { _actor: context.userId, _org: org, _target: userId, _pending: true });
    if (e2) { await admin.auth.admin.deleteUser(userId); throw new Error(e2.message); }
    await admin.auth.resetPasswordForEmail(data.email, { redirectTo: `${new URL(data.redirectTo).origin}/reset-password` });
    await audit(admin, { actorId: context.userId, action: "admin.invite", recordType: "profiles", recordId: userId });
    return { promoted: false };
  });

export const resendAdminInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), redirectTo: z.string().url().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin } = await requireAdmin(context);
    const { audit } = await import("./security.server");
    const { error } = await admin.rpc("team_resend_invite", { _actor: context.userId, _target: data.userId });
    dbError(error);
    const { data: p } = await admin.from("profiles").select("email").eq("id", data.userId).single();
    if (p) await admin.auth.resetPasswordForEmail(p.email, { redirectTo: `${new URL(data.redirectTo).origin}/reset-password` });
    await audit(admin, { actorId: context.userId, action: "admin.invite_resend", recordType: "profiles", recordId: data.userId });
    return { ok: true };
  });

/** Cancels a pending invite or removes admin access (demote to previous role; admin-only accounts are deactivated). */
export const removeAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, org } = await requireAdmin(context);
    const { audit } = await import("./security.server");
    const { data: row } = await admin.from("admin_team").select("status").eq("user_id", data.userId).maybeSingle();
    const wasPending = row?.status === "pending";
    const { data: prev, error } = await admin.rpc("team_remove_admin", { _actor: context.userId, _org: org, _target: data.userId });
    dbError(error);
    if (prev === "none") await admin.auth.admin.updateUserById(data.userId, { ban_duration: "876000h" });
    const action = wasPending ? "admin.invite_cancel" : prev === "none" ? "admin.remove" : "admin.demote";
    await audit(admin, { actorId: context.userId, action, recordType: "profiles", recordId: data.userId, meta: { to: wasPending ? "cancelled" : prev === "none" ? "deactivated" : prev } });
    return { result: action };
  });
