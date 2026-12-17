/**
 * Public self-serve sign-up: gate (toggle, honeypot, rate limits), provisioning, free tier only,
 * duplicate-email handling, email confirmation, GHL outbox event, audit. HBT only, disposable
 * fixtures with random passwords, deleted at the end. Never calls GHL (outbox QA rows are skipped downstream).
 * Run: bun scripts/qa-signup.ts (needs service-role env).
 */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { ensureSelfServeMember, signupAllowed } from "../src/lib/signup.server";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const anon = () => createClient(URL_, ANON, { auth: { persistSession: false } });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(12).toString("hex") + "Aa1!";
const users: string[] = [];
const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;

try {
  // --- Gate ---
  check("sign-up allowed when enabled", (await signupAllowed(admin, { email: `qa-su-a-${tag}@hbt.example`, ip: "203.0.113.11" })).allowed === true);
  await admin.from("security_settings").update({ allow_public_signup: false }).eq("org_id", ORG);
  check("admin toggle disables sign-up", (await signupAllowed(admin, { email: `qa-su-b-${tag}@hbt.example`, ip: "203.0.113.12" })).disabled === true);
  await admin.from("security_settings").update({ allow_public_signup: true }).eq("org_id", ORG);
  check("honeypot silently rejects", (await signupAllowed(admin, { email: `qa-su-c-${tag}@hbt.example`, ip: "203.0.113.13", honeypot: "spam" })).bot === true);
  const em = `qa-su-rl-${tag}@hbt.example`, ip = "203.0.113.14";
  for (let i = 0; i < 3; i++) await signupAllowed(admin, { email: em, ip });
  check("per-email rate limit (4th blocked)", (await signupAllowed(admin, { email: em, ip })).rate === true);
  let ipBlocked = false;
  for (let i = 0; i < 11 && !ipBlocked; i++) ipBlocked = (await signupAllowed(admin, { email: `qa-su-ip${i}-${tag}@hbt.example`, ip: "203.0.113.15" })).rate === true;
  check("per-IP rate limit (11th blocked)", ipBlocked);

  // --- Duplicate email: no second account, no enumeration signal ---
  const dupeEmail = `qa-su-dupe-${tag}@hbt.example`;
  const u1 = (await admin.auth.admin.createUser({ email: dupeEmail, password: PW, email_confirm: true })).data.user!;
  users.push(u1.id);
  const dupe = await anon().auth.signUp({ email: dupeEmail, password: PW, options: { data: { first_name: "Qa", last_name: "Dupe" } } });
  check("duplicate sign-up returns obfuscated user", (dupe.data.user?.identities?.length ?? -1) === 0);
  const { data: sameUsers } = await admin.from("profiles").select("id").ilike("email", dupeEmail);
  check("duplicate sign-up creates no second account", (sameUsers ?? []).length <= 1);

  // --- Confirmation required before access ---
  const newEmail = `qa-su-new-${tag}@hbt.example`;
  const c = anon();
  const su = await c.auth.signUp({ email: newEmail, password: PW, options: { emailRedirectTo: "http://localhost/home?welcome=1", data: { first_name: "Qa", last_name: "Signup", phone: "+13125550142" } } });
  const u2 = su.data.user!;
  users.push(u2.id);
  check("sign-up returns no session before confirmation", su.data.session === null);
  const early = await anon().auth.signInWithPassword({ email: newEmail, password: PW });
  check("unconfirmed account cannot sign in", !!early.error);
  await admin.auth.admin.updateUserById(u2.id, { email_confirm: true });
  const signed = await anon().auth.signInWithPassword({ email: newEmail, password: PW });
  check("confirmed account can sign in", !signed.error && !!signed.data.session);

  // --- Provisioning on first portal visit (portalSignedIn path) ---
  check("first provisioning creates membership", (await ensureSelfServeMember(admin, ORG, u2.id)) === true);
  check("second provisioning is a no-op", (await ensureSelfServeMember(admin, ORG, u2.id)) === false);
  const { data: m } = await admin.from("org_members").select("role").eq("org_id", ORG).eq("user_id", u2.id).maybeSingle();
  check("member role, no admin/therapist", m?.role === "member");
  const { data: prof } = await admin.from("profiles").select("first_name, last_name, phone").eq("id", u2.id).maybeSingle();
  check("profile carries name and phone", prof?.first_name === "Qa" && prof?.last_name === "Signup" && prof?.phone === "+13125550142");
  const { data: ents } = await admin.from("member_entitlements").select("id").eq("org_id", ORG).eq("user_id", u2.id);
  check("no entitlements on sign-up", (ents ?? []).length === 0);

  // --- Free tier only ---
  const mc = anon();
  await mc.auth.signInWithPassword({ email: newEmail, password: PW });
  check("free tier: podcast access", (await mc.rpc("has_podcast_access", { _uid: u2.id, _org: ORG })).data === true);
  const { data: paidCourse } = await admin.from("courses").select("id").eq("org_id", ORG).eq("status", "published").limit(1).maybeSingle();
  if (paidCourse) {
    const { data: enrol } = await mc.from("course_enrollments").select("id").eq("course_id", paidCourse.id).eq("user_id", u2.id).eq("access_status", "active");
    check("paid masterclass stays locked", (enrol ?? []).length === 0);
  }

  // --- GHL outbox + mapping + audit ---
  const { data: outbox } = await admin.from("ghl_outbox").select("event, dedupe_key").eq("org_id", ORG).eq("user_id", u2.id);
  check("portal_signup outbox event queued once", (outbox ?? []).filter((r) => r.event === "portal_signup" && r.dedupe_key === `signup:${u2.id}`).length === 1);
  check("contact sync queued", (outbox ?? []).some((r) => r.event === "contact_sync"));
  const { data: map } = await admin.from("ghl_event_mappings").select("add_tags, enabled").eq("org_id", ORG).eq("event", "portal_signup").maybeSingle();
  check("default mapping tags 'portal: free signup'", map?.enabled === true && (map.add_tags ?? []).includes("portal: free signup"));
  const { data: auditRows } = await admin.from("audit_log").select("action, is_test").eq("actor_id", u2.id).eq("action", "auth.sign_up");
  check("sign-up audited (flagged as test)", (auditRows ?? []).length === 1 && auditRows![0].is_test === true);
} catch (e) {
  check(`suite completed without exception: ${e instanceof Error ? e.message : e}`, false);
} finally {
  await admin.from("security_settings").update({ allow_public_signup: true }).eq("org_id", ORG);
  for (const id of users) {
    await admin.from("ghl_outbox").delete().eq("user_id", id);
    await admin.from("org_members").delete().eq("user_id", id);
    await admin.from("profiles").delete().eq("id", id);
    await admin.auth.admin.deleteUser(id).catch(() => undefined);
  }
  await admin.from("rate_limits").delete().like("key", "su-%");
}

let fail = 0;
for (const [n, ok, info] of results) { console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? ` — ${info}` : ""}`); if (!ok) fail++; }
console.log(`\n${results.length - fail}/${results.length} passed`);
process.exit(fail ? 1 : 0);
