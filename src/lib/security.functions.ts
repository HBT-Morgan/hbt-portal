import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { authDenial } from "./auth-denial";

export const CLIENT_ACTIONS = [
  "auth.sign_in", "auth.sign_out", "auth.sign_out_all", "auth.password_change", "auth.mfa_enroll", "auth.mfa_unenroll",
  "view.client", "view.client_list", "view.session_list", "view.payroll", "export.csv", "settings.change", "ghl.token_change", "mend.history_delete", "auth.idle_timeout",
] as const;

async function requireAdmin(ctx: { supabase: any; userId: string }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { hbtOrgId } = await import("./security.server");
  const org = await hbtOrgId(supabaseAdmin);
  const { data: ok } = await ctx.supabase.rpc("is_org_admin", { _uid: ctx.userId, _org: org });
  if (!ok) throw new Error("Forbidden");
  return { admin: supabaseAdmin, org };
}

/** Client-reported audit events (views, exports, auth UI events). Actor always = caller. */
export const logEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    action: z.enum(CLIENT_ACTIONS),
    recordType: z.string().max(40).optional().nullable(),
    recordId: z.string().max(80).optional().nullable(),
    rows: z.number().int().min(0).max(1_000_000).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit } = await import("./security.server");
    await audit(supabaseAdmin, { actorId: context.userId, action: data.action, recordType: data.recordType, recordId: data.recordId, meta: data.rows != null ? { rows: data.rows } : {} });
    return { ok: true };
  });

const emailSchema = z.object({ email: z.string().trim().toLowerCase().email().max(255) });

/** Public: may this IP try this account now? Throttling is keyed on IP + account (plus a per-IP ceiling), so nobody can lock out another person by email alone. */
export const signInGate = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => emailSchema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { requestMeta, throttleCheck } = await import("./security.server");
    const { ip } = await requestMeta();
    return { lockedSeconds: await throttleCheck(supabaseAdmin, ip, data.email) };
  });

/** Public: record a failed sign-in from this IP. */
export const signInFailed = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => emailSchema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit, requestMeta, sha256, throttleFail } = await import("./security.server");
    const { ip } = await requestMeta();
    const r = await throttleFail(supabaseAdmin, ip, data.email);
    await audit(supabaseAdmin, { actorId: null, action: "auth.sign_in_failed", recordType: "email_hash", recordId: (await sha256(data.email)).slice(0, 16), meta: { failures: r.failures } });
    return { lockedSeconds: r.lockedSeconds };
  });

/** Signed-in: reset this IP's failure counter for the account and log the successful sign-in. */
export const signInSucceeded = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit, requestMeta, throttleClear } = await import("./security.server");
    const email = String(context.claims.email ?? "").toLowerCase();
    if (email) await throttleClear(supabaseAdmin, (await requestMeta()).ip, email);
    await supabaseAdmin.from("therapists").update({ invite_status: "active" }).eq("user_id", context.userId).eq("invite_status", "invited");
    await audit(supabaseAdmin, { actorId: context.userId, action: "auth.sign_in" });
    return { ok: true };
  });

/** Requires a verified MFA session. Replaces any previous recovery codes. */
export const createRecoveryCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (context.claims.aal !== "aal2") throw new Error("Verify your authenticator first");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit, sha256 } = await import("./security.server");
    const { randomBytes } = await import("node:crypto");
    const codes = Array.from({ length: 10 }, () => { const h = randomBytes(5).toString("hex"); return `${h.slice(0, 5)}-${h.slice(5)}`; });
    await supabaseAdmin.from("mfa_recovery_codes").delete().eq("user_id", context.userId);
    await supabaseAdmin.from("mfa_recovery_codes").insert(await Promise.all(codes.map(async (c) => ({ user_id: context.userId, code_hash: await sha256(c) }))));
    await audit(supabaseAdmin, { actorId: context.userId, action: "auth.mfa_recovery_codes_created" });
    return { codes };
  });

/** Uses a one-time recovery code: removes the lost authenticator so the user re-enrolls. */
export const redeemRecoveryCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().toLowerCase().min(6).max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit, sha256 } = await import("./security.server");
    const hash = await sha256(data.code);
    const { data: row } = await supabaseAdmin.from("mfa_recovery_codes").select("id").eq("user_id", context.userId).eq("code_hash", hash).is("used_at", null).maybeSingle();
    if (!row) { await audit(supabaseAdmin, { actorId: context.userId, action: "auth.mfa_recovery_failed" }); throw new Error("That code isn't valid."); }
    await supabaseAdmin.from("mfa_recovery_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
    const { data: f } = await supabaseAdmin.auth.admin.mfa.listFactors({ userId: context.userId });
    for (const factor of f?.factors ?? []) await supabaseAdmin.auth.admin.mfa.deleteFactor({ userId: context.userId, id: factor.id });
    await audit(supabaseAdmin, { actorId: context.userId, action: "auth.mfa_recovery_used" });
    return { ok: true };
  });

export const recoveryCodesLeft = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin.from("mfa_recovery_codes").select("id", { count: "exact", head: true }).eq("user_id", context.userId).is("used_at", null);
    return { left: count ?? 0 };
  });

/** Admin: create a partner account, link it to the therapist record and send a set-password email. */
export const invitePartner = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    therapistId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().toLowerCase().email().max(255),
    redirectTo: z.string().url().max(300),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, org } = await requireAdmin(context);
    const { audit } = await import("./security.server");
    let therapistId = data.therapistId;
    if (therapistId) {
      const { data: t } = await admin.from("therapists").select("id, is_mock").eq("id", therapistId).eq("org_id", org).maybeSingle();
      if (!t) throw new Error("Therapist not found");
      if (t.is_mock) throw new Error("The mock therapist can't get a login.");
    }
    let userId: string | null = null;
    const { data: prof } = await admin.from("profiles").select("id").ilike("email", data.email).maybeSingle();
    if (prof) userId = prof.id;
    if (!userId) {
      const [first, ...rest] = data.name.split(" ");
      const { data: created, error } = await admin.auth.admin.createUser({ email: data.email, email_confirm: true, user_metadata: { first_name: first, last_name: rest.join(" ") } });
      if (error || !created.user) throw new Error(error?.message ?? "Could not create account");
      userId = created.user.id;
      await admin.from("profiles").upsert({ id: userId, email: data.email, first_name: first ?? null, last_name: rest.join(" ") || null });
    }
    const { data: taken } = await admin.from("therapists").select("id").eq("user_id", userId).maybeSingle();
    if (taken && taken.id !== therapistId) throw new Error("That account is already linked to another therapist.");
    const patch = { user_id: userId, email: data.email, invite_status: "invited", invited_at: new Date().toISOString(), active: true, updated_at: new Date().toISOString() };
    if (therapistId) await admin.from("therapists").update(patch).eq("id", therapistId);
    else {
      const { data: t, error } = await admin.from("therapists").insert({ ...patch, org_id: org, display_name: data.name }).select("id").single();
      if (error) throw new Error(error.message);
      therapistId = t.id;
    }
    await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
    const origin = new URL(data.redirectTo).origin;
    await admin.auth.resetPasswordForEmail(data.email, { redirectTo: `${origin}/reset-password` });
    await audit(admin, { actorId: context.userId, action: "partner.invite", recordType: "therapists", recordId: therapistId });
    return { therapistId };
  });

/** Admin: deactivate/reactivate a partner. Deactivated partners are blocked from signing in. */
export const setPartnerActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ therapistId: z.string().uuid(), active: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, org } = await requireAdmin(context);
    const { data: t } = await admin.from("therapists").select("id, user_id, invite_status").eq("id", data.therapistId).eq("org_id", org).maybeSingle();
    if (!t) throw new Error("Therapist not found");
    if (t.user_id) {
      await admin.auth.admin.updateUserById(t.user_id, { ban_duration: data.active ? "none" : "876000h" });
      if (!data.active) await admin.auth.admin.signOut(t.user_id, "global").catch(() => undefined);
    }
    const status = !t.user_id ? "not_invited" : data.active ? (t.invite_status === "deactivated" ? "invited" : t.invite_status) : "deactivated";
    await admin.from("therapists").update({ active: data.active, invite_status: status, updated_at: new Date().toISOString() }).eq("id", t.id);
    return { ok: true };
  });

/** Signed-in user: their own data only (RLS as the caller). */
export const exportMyData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const sb = context.supabase;
    const uid = context.userId;
    const [profile, entitlements, enrollments, sessions, progress, credits, resources, quizzes, drafts] = await Promise.all([
      sb.from("profiles").select("email, first_name, last_name, phone, created_at").eq("id", uid).maybeSingle(),
      sb.from("member_entitlements").select("product_id, status, source, granted_at, products(name)").eq("user_id", uid),
      sb.from("course_enrollments").select("course_id, access_status, enrolled_at, courses(title)").eq("user_id", uid),
      sb.from("sessions").select("starts_at, ends_at, status, created_at").eq("member_user_id", uid),
      sb.from("lesson_progress").select("lesson_id, completed_at, last_viewed_at, lessons(title)").eq("user_id", uid),
      sb.from("session_credit_ledger").select("delta, reason, created_at").eq("user_id", uid),
      sb.from("resource_access").select("resource_slug,source,granted_at").eq("user_id",uid),
      sb.from("quiz_submissions").select("*").eq("user_id",uid),
      sb.from("resource_drafts").select("resource_slug,content,updated_at").eq("user_id",uid),
    ]);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit } = await import("./security.server");
    await audit(supabaseAdmin, { actorId: uid, action: "data.export_self" });
    return {
      exported_at: new Date().toISOString(),
      profile: profile.data, entitlements: entitlements.data ?? [], enrollments: enrollments.data ?? [],
      resources: resources.data ?? [], quiz_submissions: quizzes.data ?? [], resource_drafts: drafts.data ?? [],
      sessions: sessions.data ?? [], progress: progress.data ?? [], session_credits: credits.data ?? [],
    };
  });

export const requestDeletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit, hbtOrgId } = await import("./security.server");
    const org = await hbtOrgId(supabaseAdmin);
    const { data: open } = await context.supabase.from("deletion_requests").select("id").eq("user_id", context.userId).eq("status", "pending").maybeSingle();
    if (open) return { id: open.id };
    const { data, error } = await context.supabase.from("deletion_requests").insert({ org_id: org, user_id: context.userId }).select("id").single();
    if (error) throw new Error(error.message);
    await audit(supabaseAdmin, { actorId: context.userId, action: "data.deletion_requested", recordType: "deletion_requests", recordId: data.id });
    return { id: data.id };
  });

/** Admin confirms deletion: removes profile, chat history, avatar and account; anonymizes sessions kept for payroll. */
export const confirmDeletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ requestId: z.string().uuid(), decision: z.enum(["completed", "declined"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { admin, org } = await requireAdmin(context);
    const { audit } = await import("./security.server");
    const { data: req } = await admin.from("deletion_requests").select("id, user_id, visitor_id, status").eq("id", data.requestId).eq("org_id", org).maybeSingle();
    if (!req || req.status !== "pending") throw new Error("Request not found");
    if (req.user_id && req.user_id === context.userId) throw new Error("You can't delete your own admin account here.");
    if (data.decision === "completed" && req.visitor_id) {
      // Website widget visitor: remove their conversations and the lead record.
      await admin.from("guide_sessions").delete().eq("visitor_id", req.visitor_id);
      await admin.from("guide_visitors").delete().eq("id", req.visitor_id);
    }
    if (data.decision === "completed" && req.user_id) {
      const uid = req.user_id;
      await admin.from("sessions").update({ member_user_id: null, ghl_contact_id: null, join_url: null }).eq("member_user_id", uid);
      await admin.from("mend_threads").delete().eq("user_id", uid);
      const { data: p } = await admin.from("profiles").select("avatar_path").eq("id", uid).maybeSingle();
      if (p?.avatar_path) await admin.storage.from("avatars").remove([p.avatar_path]);
      await admin.from("mend_consents").delete().eq("user_id", uid);
      await admin.from("lesson_progress").delete().eq("user_id", uid);
      await admin.from("member_entitlements").delete().eq("user_id", uid);
      await admin.from("course_enrollments").delete().eq("user_id", uid);
      await admin.from("org_members").delete().eq("user_id", uid);
      await admin.from("mfa_recovery_codes").delete().eq("user_id", uid);
      await admin.from("profiles").delete().eq("id", uid);
      await admin.auth.admin.deleteUser(uid);
    }
    await admin.from("deletion_requests").update({ status: data.decision, resolved_at: new Date().toISOString(), resolved_by: context.userId }).eq("id", req.id);
    await audit(admin, { actorId: context.userId, action: `data.deletion_${data.decision}`, recordType: "deletion_requests", recordId: req.id });
    return { ok: true };
  });

/** Admin: MFA coverage of staff (admins + partners) and open deletion requests. */
export const securityOverview = createServerFn({ method: "GET" })
  .middleware([authDenial, requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { admin, org } = await requireAdmin(context);
    const [{ data: admins }, { data: supers }, { data: partners }, { data: reqs }] = await Promise.all([
      admin.from("org_members").select("user_id").eq("org_id", org).eq("role", "client_admin"),
      admin.from("platform_admins").select("user_id"),
      admin.from("therapists").select("user_id, display_name").eq("org_id", org).eq("active", true).not("user_id", "is", null),
      admin.from("deletion_requests").select("id, user_id, visitor_email, requested_at").eq("org_id", org).eq("status", "pending").order("requested_at"),
    ]);
    const staff = new Map<string, string>();
    for (const r of [...(admins ?? []), ...(supers ?? [])]) staff.set(r.user_id, "admin");
    for (const p of partners ?? []) if (p.user_id && !staff.has(p.user_id)) staff.set(p.user_id, "partner");
    const ids = [...staff.keys(), ...(reqs ?? []).map((r) => r.user_id).filter((id): id is string => !!id)];
    const { data: profiles } = ids.length ? await admin.from("profiles").select("id, email").in("id", ids) : { data: [] };
    const email = new Map((profiles ?? []).map((p) => [p.id, p.email]));
    const people = await Promise.all([...staff.entries()].map(async ([id, role]) => {
      const { data } = await admin.auth.admin.mfa.listFactors({ userId: id });
      return { email: email.get(id) ?? "(no profile)", role, mfa: !!data?.factors?.some((f) => f.status === "verified") };
    }));
    return { people, deletionRequests: (reqs ?? []).map((r) => ({ id: r.id, email: r.user_id ? (email.get(r.user_id) ?? "(unknown)") : `${r.visitor_email ?? "(unknown)"} (website visitor)`, requested_at: r.requested_at })) };
  });

/** Admin: run Healing Guide retention cleanup now. */
export const runRetentionNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { admin } = await requireAdmin(context);
    const { data } = await admin.rpc("run_mend_retention_job", { _trigger: "manual" });
    return { deleted: (data as number) ?? 0 };
  });

/** Admin: send queued GoHighLevel updates now. */
export const runOutboxNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { admin } = await requireAdmin(context);
    const { processOutbox } = await import("./ghl/service.server");
    const stats = await processOutbox(admin, { limit: 100 });
    await admin.rpc("record_job_run", { _job: "ghl_outbox", _ok: true, _result: stats, _trigger: "manual" });
    return stats;
  });
