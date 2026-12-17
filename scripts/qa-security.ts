/**
 * 1-credit model, partner isolation, MFA/idle rules, audit log append-only, outbox minimalism, data export, retention.
 * HBT only, disposable fixtures with random passwords, deleted at the end (audit rows are append-only by design and stay).
 * Never calls real GHL or AI. Run: bun scripts/qa-security.ts (needs service-role env).
 */
import { elevate } from "./qa-mfa";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { creditsLabel } from "../src/lib/credits";
import { homeFor, idleMinutesFor, mfaRequired } from "../src/lib/security-rules";
import { IP_LIMIT, lockoutMinutes, throttleCheck, throttleFail, throttleKeys } from "../src/lib/security.server";
import { maskIdentifiers } from "../src/lib/mend/safety";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(16).toString("hex") + "A!";
const users: string[] = [];
const therapists: string[] = [];
const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;

async function mkUser(label: string, role: "member" | "client_admin" | null, last = "Smith") {
  const email = `qa-sec-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: PW, email_confirm: true })).data.user!;
  users.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label, last_name: last, phone: "555-0100" });
  if (role) await admin.from("org_members").insert({ org_id: ORG, user_id: u.id, role });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password: PW }); await elevate(c);
  return { id: u.id, c, email };
}
async function mkPartner(label: string) {
  const u = await mkUser(label, null);
  const { data: t, error } = await admin.from("therapists").insert({ org_id: ORG, display_name: `QA Sec ${label} ${tag}`, user_id: u.id, active: true, is_mock: false, invite_status: "active", timezone: "America/New_York", session_minutes: 60, buffer_minutes: 0, min_notice_hours: 24, max_days_out: 30, weekly_hours: {} }).select("id").single();
  if (error) throw error;
  therapists.push(t.id);
  return { ...u, therapistId: t.id as string };
}
async function mkSession(member: string, therapist: string, startsAt: Date, status = "booked", isTest = true) {
  const { data, error } = await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-sec-${randomBytes(6).toString("hex")}`, member_user_id: member, therapist_id: therapist, starts_at: startsAt.toISOString(), ends_at: new Date(startsAt.getTime() + 3600e3).toISOString(), status, source: "portal", provider: "simulated", is_test: isTest }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

try {
  // ---------- pure ----------
  check("credit label singular", creditsLabel(1) === "1 session credit");
  check("credit label plural", creditsLabel(3) === "3 session credits");
  const adminA = { isAdmin: true, isPartner: false, isMember: true }, partnerA = { isAdmin: false, isPartner: true, isMember: false }, memberA = { isAdmin: false, isPartner: false, isMember: true };
  check("MFA required for admins", mfaRequired(adminA));
  check("MFA required for therapists", mfaRequired(partnerA));
  check("MFA optional for members", !mfaRequired(memberA));
  check("idle 24 hours for staff", idleMinutesFor(partnerA, null) === 1440 && idleMinutesFor(adminA, null) === 1440);
  check("idle 30 min for members", idleMinutesFor(memberA, null) === 30);
  check("therapist-only lands on /therapist", homeFor(partnerA) === "/therapist");
  check("member and admin land on /home", homeFor(memberA) === "/home" && homeFor(adminA) === "/home");
  check("no lockout before 5 failures", lockoutMinutes(4) === 0);
  check("progressive lockout", lockoutMinutes(5) === 1 && lockoutMinutes(7) === 4 && lockoutMinutes(20) === 60);
  const masked = maskIdentifiers("mail me at jo@ex.com or 555-123-4567, ssn 123-45-6789");
  check("Mend masks email/phone/SSN", !/jo@ex\.com|555-123-4567|123-45-6789/.test(masked), masked);

  // ---------- existing admin must get the MFA enrollment flow (not be locked out) ----------
  const { data: josh } = await admin.from("profiles").select("id").ilike("email", "josh@joshbarter.com").maybeSingle();
  if (josh) {
    const { data: f } = await admin.auth.admin.mfa.listFactors({ userId: josh.id });
    const { data: au } = await admin.auth.admin.getUserById(josh.id);
    check("existing admin account not banned", !(au.user as { banned_until?: string } | null)?.banned_until || new Date((au.user as any).banned_until) < new Date());
    check("existing admin has enroll-or-verify path", Array.isArray(f?.factors), JSON.stringify(f?.factors?.map((x) => x.status)));
  }

  // ---------- fixtures ----------
  const A = await mkUser("membera", "member", "Anderson");
  const B = await mkUser("memberb", "member", "Brown");
  const ADM = await mkUser("admin", "client_admin");
  const P1 = await mkPartner("p1");
  const P2 = await mkPartner("p2");
  const day = 86400e3;
  const sA = await mkSession(A.id, P1.therapistId, new Date(Date.now() + 3 * day));
  const sB = await mkSession(B.id, P2.therapistId, new Date(Date.now() + 4 * day));

  // ---------- 1 credit = 1 session ----------
  await admin.rpc("grant_session_lot", { _org: ORG, _user: A.id, _qty: 3, _unit_cents: 49900, _source: "manual", _product: null, _dedupe: `qa-sec-${tag}`, _is_test: true });
  const { data: bal } = await A.c.rpc("session_credit_balance", { _org: ORG });
  check("balance is whole credits", bal === 3, String(bal));
  const { data: adj, error: adjErr } = await ADM.c.rpc("admin_adjust_credits", { _user: A.id, _delta: -1, _reason: "qa" });
  check("admin adjusts in whole credits", !adjErr && adj === -1 && (await A.c.rpc("session_credit_balance", { _org: ORG })).data === 2, adjErr?.message);

  // ---------- partner isolation ----------
  const range = { _from: new Date(Date.now() - day).toISOString(), _to: new Date(Date.now() + 60 * day).toISOString() };
  const { data: p1s } = await P1.c.rpc("partner_sessions", range);
  check("therapist sees own sessions", (p1s ?? []).some((r: any) => r.id === sA));
  check("therapist never sees other therapists' sessions", !(p1s ?? []).some((r: any) => r.id === sB));
  const row: any = (p1s ?? []).find((r: any) => r.id === sA);
  check("client shown as first name + last initial", row?.client_name === "membera A.", row?.client_name);
  check("therapist list has no phone/notes fields", row && !("phone" in row) && !Object.keys(row).some((k) => /note|reason/i.test(k)));
  check("therapist cannot read other therapist session directly", !((await P1.c.from("sessions").select("id").eq("id", sB)).data ?? []).length);
  check("therapist cannot read client profiles", !((await P1.c.from("profiles").select("id, phone").eq("id", A.id)).data ?? []).length);
  check("therapist cannot read client purchases", !((await P1.c.from("member_entitlements").select("id").eq("user_id", A.id)).data ?? []).length);
  check("therapist cannot read client progress", !((await P1.c.from("lesson_progress").select("id").eq("user_id", A.id)).data ?? []).length);
  check("therapist cannot read Healing Guide", !((await P1.c.from("mend_threads").select("id").eq("user_id", A.id)).data ?? []).length);
  check("therapist cannot read credit ledger", !((await P1.c.from("session_credit_ledger").select("id").eq("user_id", A.id)).data ?? []).length);
  const { data: pay2 } = await admin.from("payroll_payments").insert({ org_id: ORG, therapist_id: P2.therapistId, period_start: "2026-01-01", period_end: "2026-01-14", paid_on: "2026-01-15", therapist_amount_cents: 100 }).select("id").single();
  check("therapist cannot read other therapists' payouts", !((await P1.c.from("payroll_payments").select("id").eq("therapist_id", P2.therapistId)).data ?? []).length);
  check("therapist reads own therapist row", !!(await P1.c.from("therapists").select("id").eq("id", P1.therapistId).maybeSingle()).data);
  check("therapist is not an admin", !(await P1.c.rpc("is_org_admin", { _uid: P1.id, _org: ORG })).data);
  check("therapist is not an org member (no member nav)", !(await P1.c.from("org_members").select("id").eq("user_id", P1.id).maybeSingle()).data);
  check("therapist cannot read audit log", !((await P1.c.from("audit_log").select("id").limit(1)).data ?? []).length);
  const { error: avErr } = await P1.c.rpc("partner_update_availability", { _weekly: { "1": [["09:00", "12:00"]] }, _tz: "America/Chicago", _meeting_url: "https://meet.example/p1" });
  check("therapist edits own availability", !avErr, avErr?.message);
  const { error: badLink } = await P1.c.rpc("partner_update_availability", { _weekly: null, _tz: "", _meeting_url: "http://insecure" });
  check("therapist meeting link must be https", !!badLink);
  check("member cannot call therapist_update_availability", !!(await A.c.rpc("partner_update_availability", { _weekly: {}, _tz: "UTC", _meeting_url: "" })).error);
  check("member therapist_sessions returns nothing", !((await A.c.rpc("partner_sessions", range)).data ?? []).length);

  // ---------- deactivate / reactivate ----------
  await admin.auth.admin.updateUserById(P2.id, { ban_duration: "876000h" });
  const c2 = createClient(URL_, ANON, { auth: { persistSession: false } });
  check("deactivated therapist cannot sign in", !!(await c2.auth.signInWithPassword({ email: P2.email, password: PW })).error);
  await admin.auth.admin.updateUserById(P2.id, { ban_duration: "none" });
  check("reactivated therapist can sign in", !(await c2.auth.signInWithPassword({ email: P2.email, password: PW })).error);
  const { data: mock } = await admin.from("therapists").select("invite_status, user_id").eq("org_id", ORG).eq("is_mock", true).limit(1).maybeSingle();
  if (mock) check("mock therapist is 'not invited' with no account", mock.invite_status === "not_invited" && !mock.user_id);

  // ---------- audit log ----------
  await admin.from("sessions").update({ status: "cancelled" }).eq("id", sB);
  const { data: entries } = await admin.from("audit_log").select("action, record_id").in("record_id", [sA, sB, A.id]);
  const acts = new Set((entries ?? []).map((e) => e.action));
  check("audit: session create logged", acts.has("session.create"));
  check("audit: session status change logged", acts.has("session.status"));
  check("audit: credit adjustment logged", acts.has("credits.adjust"));
  const { data: anyRow } = await admin.from("audit_log").select("id").limit(1).single();
  check("admin can read audit log", ((await ADM.c.from("audit_log").select("id").limit(1)).data ?? []).length === 1);
  check("admin cannot insert audit rows", !!(await ADM.c.from("audit_log").insert({ action: "fake" })).error);
  await ADM.c.from("audit_log").update({ action: "tampered" }).eq("id", anyRow!.id);
  await ADM.c.from("audit_log").delete().eq("id", anyRow!.id);
  const after = (await admin.from("audit_log").select("action").eq("id", anyRow!.id).maybeSingle()).data;
  check("admin cannot update or delete audit rows", !!after && after.action !== "tampered");
  check("service role cannot update audit rows", !!(await admin.from("audit_log").update({ action: "tampered" }).eq("id", anyRow!.id)).error);
  check("service role cannot delete audit rows", !!(await admin.from("audit_log").delete().eq("id", anyRow!.id)).error);
  check("member cannot read audit log", !((await A.c.from("audit_log").select("id").limit(1)).data ?? []).length);

  // ---------- settings ----------
  await ADM.c.auth.refreshSession();
  check("refresh retains admin aal2", (await ADM.c.auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel === "aal2");
  check("refreshed admin retains privileged access", (await ADM.c.rpc("is_org_admin", { _uid: ADM.id, _org: ORG })).data === true);
  const { data: sec } = await A.c.from("security_settings").select("idle_minutes_staff, idle_minutes_member, mend_retention_days, show_hipaa_badge").eq("org_id", ORG).single();
  check("idle defaults 1440/30, retention 90", sec?.idle_minutes_staff === 1440 && sec?.idle_minutes_member === 30 && sec?.mend_retention_days === 90, JSON.stringify(sec));
  check("HIPAA badge off by default", sec?.show_hipaa_badge === false);
  await A.c.from("security_settings").update({ idle_minutes_member: 999 }).eq("org_id", ORG);
  check("member cannot change security settings", (await admin.from("security_settings").select("idle_minutes_member").eq("org_id", ORG).single()).data?.idle_minutes_member === 30);
  check("admin cannot set unsupported staff idle limit", !!(await ADM.c.from("security_settings").update({ idle_minutes_staff: 61 }).eq("org_id", ORG)).error);
  const { data: trust } = await anon.rpc("public_trust_settings");
  check("public trust settings hide NPP link when badge off", (trust as any)?.[0]?.show_hipaa_badge === false && (trust as any)?.[0]?.npp_url === null);

  // ---------- outbox minimalism (non-test row so the trigger fires; outbox is never processed here) ----------
  const sReal = await mkSession(B.id, P2.therapistId, new Date(Date.now() + 5 * day), "booked", false);
  await admin.from("sessions").update({ status: "cancelled" }).eq("id", sReal);
  const { data: ob } = await admin.from("ghl_outbox").select("event, payload").in("user_id", [A.id, B.id]).like("event", "session%");
  check("session outbox events exist", (ob ?? []).length > 0);
  check("session outbox payload = event + time only", (ob ?? []).every((r) => Object.keys(r.payload as object).every((k) => ["session", "starts_at"].includes(k))), JSON.stringify(ob?.[0]?.payload));

  // ---------- data export (own data only) ----------
  const [ss, ents, prof] = await Promise.all([A.c.from("sessions").select("id, member_user_id"), A.c.from("member_entitlements").select("user_id"), A.c.from("profiles").select("id")]);
  check("export sessions contain only own", (ss.data ?? []).length > 0 && (ss.data ?? []).every((r) => r.member_user_id === A.id));
  check("export entitlements contain only own", (ents.data ?? []).every((r) => r.user_id === A.id));
  check("export profile is only own", (prof.data ?? []).every((r) => r.id === A.id));

  // ---------- deletion requests ----------
  check("member can request own deletion", !(await A.c.from("deletion_requests").insert({ org_id: ORG, user_id: A.id })).error);
  check("member cannot request deletion for others", !!(await A.c.from("deletion_requests").insert({ org_id: ORG, user_id: B.id })).error);

  // ---------- retention ----------
  const old = new Date(Date.now() - 200 * day).toISOString();
  const { data: tOld } = await admin.from("mend_threads").insert({ org_id: ORG, user_id: A.id, title: "qa old", updated_at: old, created_at: old }).select("id").single();
  const { data: tNew } = await admin.from("mend_threads").insert({ org_id: ORG, user_id: A.id, title: "qa new" }).select("id").single();
  check("members cannot run retention cleanup", !!(await A.c.rpc("mend_retention_cleanup")).error);
  await admin.rpc("mend_retention_cleanup");
  check("retention deletes expired threads", !(await admin.from("mend_threads").select("id").eq("id", tOld!.id).maybeSingle()).data);
  check("retention keeps recent threads", !!(await admin.from("mend_threads").select("id").eq("id", tNew!.id).maybeSingle()).data);

  // ---------- server-only tables ----------
  check("auth_attempts not client-readable", !((await ADM.c.from("auth_attempts").select("email").limit(1)).data ?? []).length);
  check("recovery codes not client-readable", !((await ADM.c.from("mfa_recovery_codes").select("id").limit(1)).data ?? []).length);

  // ---------- two-step (aal2) enforced in the database for staff ----------
  const aal1 = async (email: string) => { const c = createClient(URL_, ANON, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email, password: PW }); return c; };
  const ADM1 = await aal1(ADM.email);
  check("admin at aal1: is_org_admin false", !(await ADM1.rpc("is_org_admin", { _uid: ADM.id, _org: ORG })).data);
  check("admin at aal1 cannot read audit log", !((await ADM1.from("audit_log").select("id").limit(1)).data ?? []).length);
  check("admin at aal1 cannot read other members' sessions", !((await ADM1.from("sessions").select("id").eq("id", sA)).data ?? []).length);
  check("admin at aal1 cannot read client profiles", !((await ADM1.from("profiles").select("id").eq("id", A.id)).data ?? []).length);
  check("admin at aal1 cannot read job status", !((await ADM1.from("job_runs").select("job")).data ?? []).length);
  check("admin at aal1 still sees own staff role (enrollment reachable)", !!((await ADM1.rpc("my_staff_roles")).data as { admin?: boolean } | null)?.admin);
  const fresh = `qa-sec-fresh-admin-${tag}@hbt.example`;
  const fu = (await admin.auth.admin.createUser({ email: fresh, password: PW, email_confirm: true })).data.user!; users.push(fu.id);
  await admin.from("profiles").upsert({ id: fu.id, email: fresh }); await admin.from("org_members").insert({ org_id: ORG, user_id: fu.id, role: "client_admin" });
  const en = await (await aal1(fresh)).auth.mfa.enroll({ factorType: "totp", friendlyName: "qa-aal1-enroll" });
  check("admin at aal1 can start MFA enrollment", !en.error && !!en.data?.totp.secret, en.error?.message);
  check("admin at aal2: is_org_admin true", !!(await ADM.c.rpc("is_org_admin", { _uid: ADM.id, _org: ORG })).data);
  check("admin at aal2 reads audit log", ((await ADM.c.from("audit_log").select("id").limit(1)).data ?? []).length === 1);
  check("admin at aal2 reads client sessions", ((await ADM.c.from("sessions").select("id").eq("id", sA)).data ?? []).length === 1);
  const P1a = await aal1(P1.email);
  check("therapist at aal1: therapist_sessions empty", !((await P1a.rpc("partner_sessions", range)).data ?? []).length);
  check("therapist at aal1 cannot read own sessions table rows", !((await P1a.from("sessions").select("id").eq("therapist_id", P1.therapistId)).data ?? []).length);
  check("therapist at aal1 cannot edit availability", !!(await P1a.rpc("partner_update_availability", { _weekly: null, _tz: "", _meeting_url: "" })).error);
  check("therapist at aal1 cannot read payouts", !((await P1a.from("payroll_payments").select("id").eq("therapist_id", P1.therapistId)).data ?? []).length);
  check("therapist at aal1 still sees own staff role", !!((await P1a.rpc("my_staff_roles")).data as { partner?: boolean } | null)?.partner);
  check("therapist at aal2: therapist_sessions returns own", ((await P1.c.rpc("partner_sessions", range)).data ?? []).length > 0);
  const M1 = await aal1(A.email);
  check("member unaffected at aal1 (reads own profile)", !!(await M1.from("profiles").select("id").eq("id", A.id).maybeSingle()).data);

  // ---------- sign-in throttling: IP + account, plus per-IP ceiling ----------
  const victim = `qa-sec-victim-${tag}@hbt.example`, ipAtk = `qa-atk-${tag}`, ipOwner = `qa-own-${tag}`, ipBulk = `qa-bulk-${tag}`;
  for (let i = 0; i < 6; i++) await throttleFail(admin, ipAtk, victim);
  check("attacker IP locked for that account", (await throttleCheck(admin, ipAtk, victim)) > 0);
  check("real owner on another IP is not locked out", (await throttleCheck(admin, ipOwner, victim)) === 0);
  for (let i = 0; i < IP_LIMIT; i++) await throttleFail(admin, ipBulk, `qa-sec-spray${i}-${tag}@hbt.example`);
  check("per-IP ceiling locks spraying IP for any account", (await throttleCheck(admin, ipBulk, `qa-sec-fresh-${tag}@hbt.example`)) > 0);
  check("per-IP ceiling does not affect other IPs", (await throttleCheck(admin, ipOwner, `qa-sec-fresh-${tag}@hbt.example`)) === 0);
  check("throttle table not client-readable", !((await ADM.c.from("auth_throttle").select("key").limit(1)).data ?? []).length);
  const keys = new Set<string>();
  for (const [ip, em] of [[ipAtk, victim], [ipOwner, victim], [ipBulk, `qa-sec-fresh-${tag}@hbt.example`], ...Array.from({ length: IP_LIMIT }, (_, i) => [ipBulk, `qa-sec-spray${i}-${tag}@hbt.example`])] as [string, string][]) { const k = await throttleKeys(ip, em); keys.add(k.pair); keys.add(k.ip); }
  await admin.from("auth_throttle").delete().in("key", [...keys]);
  check("throttle fixtures cleaned", !((await admin.from("auth_throttle").select("key").in("key", [...keys])).data ?? []).length);

  // ---------- audit test flag ----------
  const { data: tagged } = await admin.from("audit_log").select("is_test").in("record_id", [sA, A.id]);
  check("QA audit entries flagged is_test", !!tagged?.length && tagged.every((r) => r.is_test));
  const { data: realRows } = await admin.from("audit_log").select("id").eq("is_test", false).in("record_id", [sA, A.id]);
  check("no QA entries appear as real", !(realRows ?? []).length);
  check("is_test cannot be edited (append-only)", !!(await admin.from("audit_log").update({ is_test: false }).eq("record_id", sA)).error);

  // ---------- scheduled jobs ----------
  await admin.rpc("run_mend_retention_job", { _trigger: "qa" });
  const { data: jr } = await admin.from("job_runs").select("ok, last_run_at").eq("job", "mend_retention").maybeSingle();
  check("retention job records last run", !!jr?.ok && Date.now() - new Date(jr.last_run_at!).getTime() < 60e3);
  check("members cannot read job status", !((await A.c.from("job_runs").select("job")).data ?? []).length);
  check("cron token verify rejects bad token", !(await admin.rpc("verify_cron_token", { _name: "ghl_outbox", _token: "0".repeat(64) })).data);
  check("members cannot call verify_cron_token", !!(await A.c.rpc("verify_cron_token", { _name: "ghl_outbox", _token: "x" })).error);
  check("members cannot record job runs", !!(await A.c.rpc("record_job_run", { _job: "ghl_outbox", _ok: true, _result: {}, _trigger: "x" })).error);
  if (pay2) await admin.from("payroll_payments").delete().eq("id", pay2.id);
} catch (e) {
  check("script error", false, e instanceof Error ? e.message : String(e));
} finally {
  if (users.length) {
    await admin.from("deletion_requests").delete().in("user_id", users);
    await admin.from("ghl_outbox").delete().in("user_id", users);
    await admin.from("mend_threads").delete().in("user_id", users);
    await admin.from("session_credit_ledger").delete().in("user_id", users);
    await admin.from("sessions").delete().in("member_user_id", users);
    await admin.from("session_credit_lots").delete().in("user_id", users);
  }
  if (therapists.length) {
    await admin.from("payroll_payments").delete().in("therapist_id", therapists);
    await admin.from("sessions").delete().in("therapist_id", therapists);
    await admin.from("therapist_links").delete().in("therapist_id", therapists);
    await admin.from("therapist_overrides").delete().in("therapist_id", therapists);
    await admin.from("therapists").delete().in("id", therapists);
  }
  for (const u of users) { await admin.from("org_members").delete().eq("user_id", u); await admin.from("profiles").delete().eq("id", u); await admin.auth.admin.deleteUser(u); }
}
let pass = 0;
for (const [n, ok, info] of results) { if (ok) pass++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `  (${info})` : ""}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
