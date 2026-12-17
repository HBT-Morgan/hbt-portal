/**
 * HBT access/RLS regression suite. Runs entirely inside the healing-broken-trust org.
 * Creates temporary fixtures (users, course, product, collection, therapist, session) with a random
 * per-run tag and password, then deletes all of them at the end.
 * Run: bun scripts/qa-seed-validate.ts (needs service-role env + dev server on :8080).
 */
import { elevate } from "./qa-mfa";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(16).toString("hex") + "Aa1!";
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const users: string[] = [];
const emails: string[] = [];
let courseId = "", lockedCourseId = "", productId = "", collectionId = "", therapistId = "";

const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;

async function mkUser(label: string, role: "member" | "client_admin" | null) {
  const email = `qa-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: PW, email_confirm: true })).data.user!;
  users.push(u.id); emails.push(email);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label });
  if (role) await admin.from("org_members").insert({ org_id: ORG, user_id: u.id, role });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PW });
  if (!error) await elevate(c);
  if (error) throw new Error(`${email}: ${error.message}`);
  return { id: u.id, email, c };
}
async function mkCourse(slug: string, locked: boolean) {
  const { data: c } = await admin.from("courses").insert({ org_id: ORG, slug: `${slug}-${tag}`, title: `QA ${slug}`, status: "published", show_when_locked: locked, position: 99 }).select().single();
  const { data: m } = await admin.from("modules").insert({ org_id: ORG, course_id: c!.id, title: "QA module" }).select().single();
  for (let i = 0; i < 3; i++) await admin.from("lessons").insert({ org_id: ORG, course_id: c!.id, module_id: m!.id, title: `QA lesson ${i}`, status: "published", position: i });
  await admin.from("lessons").insert({ org_id: ORG, course_id: c!.id, module_id: m!.id, title: "QA draft", status: "draft", position: 9 });
  return c!;
}
const ids = async (c: SupabaseClient, table: string, col: string, val: string) => ((await c.from(table).select("id").eq(col, val)).data ?? []).length;

try {
  // ---------- FIXTURES ----------
  const course = await mkCourse("qa-enrolled", false); courseId = course.id;
  const locked = await mkCourse("qa-product", true); lockedCourseId = locked.id;
  productId = (await admin.from("products").insert({ org_id: ORG, slug: `qa-product-${tag}`, name: "QA product", includes_podcast: true, purchase_url: "https://example.com/qa" }).select().single()).data!.id;
  await admin.from("product_courses").insert({ product_id: productId, course_id: lockedCourseId, org_id: ORG });
  collectionId = (await admin.from("download_collections").insert({ org_id: ORG, title: `QA collection ${tag}`, access: "entitled", published: true }).select().single()).data!.id;
  await admin.from("product_collections").insert({ product_id: productId, collection_id: collectionId, org_id: ORG });
  await admin.from("download_files").insert({ org_id: ORG, collection_id: collectionId, title: "QA file", external_url: "https://example.com/f.pdf" });

  const M = await mkUser("member", "member");           // enrolled + entitled
  const N = await mkUser("nonentitled", "member");      // member, owns nothing
  const T = await mkUser("therapist", "member");        // linked therapist
  const A = await mkUser("admin", "client_admin");
  const X = await mkUser("outsider", null);             // signed in, not an HBT member

  await admin.from("course_enrollments").insert({ org_id: ORG, course_id: courseId, user_id: M.id, access_status: "active", access_source: "manual" });
  await admin.from("member_entitlements").insert({ org_id: ORG, user_id: M.id, product_id: productId, status: "active", source: "manual" });
  therapistId = (await admin.from("therapists").insert({ org_id: ORG, user_id: T.id, display_name: `QA therapist ${tag}` }).select().single()).data!.id;
  await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-appt-${tag}`, member_user_id: M.id, therapist_id: therapistId, starts_at: new Date().toISOString(), status: "booked", source: "qa" });
  await admin.from("therapist_rates").insert({ org_id: ORG, therapist_id: therapistId, rate_type: "per_session", amount: 100, effective_from: "2026-01-01" });

  // ---------- COURSE ACCESS ----------
  check("Enrolled member reads enrolled course lessons", (await ids(M.c, "lessons", "course_id", courseId)) === 3);
  check("Member never sees draft lessons", ((await M.c.from("lessons").select("id").eq("course_id", courseId).eq("status", "draft")).data ?? []).length === 0);
  check("Entitled member reads course via product", (await ids(M.c, "lessons", "course_id", lockedCourseId)) === 3);
  check("Non-entitled member sees locked course card", (await ids(N.c, "courses", "id", lockedCourseId)) === 1);
  check("Non-entitled member cannot read locked lessons", (await ids(N.c, "lessons", "course_id", lockedCourseId)) === 0);
  check("Non-entitled member cannot read enrolled-only lessons", (await ids(N.c, "lessons", "course_id", courseId)) === 0);
  check("Outsider sees no HBT courses", (await ids(X.c, "courses", "id", courseId)) === 0);
  check("Signed-out sees no courses", (await ids(anon, "courses", "id", courseId)) === 0);
  check("Signed-out sees no lessons", (await ids(anon, "lessons", "course_id", courseId)) === 0);
  check("Admin reads all lessons incl. draft", (await ids(A.c, "lessons", "course_id", courseId)) === 4);

  // ---------- WRITES / ESCALATION ----------
  const selfEnroll = await N.c.from("course_enrollments").insert({ org_id: ORG, course_id: lockedCourseId, user_id: N.id, access_status: "active", access_source: "manual" });
  check("Member cannot self-enroll", !!selfEnroll.error);
  const selfEnt = await N.c.from("member_entitlements").insert({ org_id: ORG, user_id: N.id, product_id: productId, status: "active", source: "manual" });
  check("Member cannot self-grant entitlement", !!selfEnt.error);
  const promote = await N.c.from("org_members").update({ role: "client_admin" }).eq("user_id", N.id).select();
  check("Member cannot promote self", !!promote.error || (promote.data ?? []).length === 0);
  const editCourse = await M.c.from("courses").update({ title: "hacked" }).eq("id", courseId).select();
  check("Member cannot edit courses", !!editCourse.error || (editCourse.data ?? []).length === 0);
  const outsiderJoin = await X.c.from("org_members").insert({ org_id: ORG, user_id: X.id, role: "member" });
  check("Outsider cannot join HBT", !!outsiderJoin.error);
  const adminAddsMember = await A.c.from("org_members").insert({ org_id: ORG, user_id: X.id, role: "member" });
  check("Admin cannot insert org members directly (server fn only)", !!adminAddsMember.error);
  const adminEnt = await A.c.from("member_entitlements").insert({ org_id: ORG, user_id: N.id, product_id: productId, status: "active", source: "manual" }).select().single();
  check("Admin can grant an entitlement", !adminEnt.error);
  check("Granted member now reads product course", (await ids(N.c, "lessons", "course_id", lockedCourseId)) === 3);
  await A.c.from("member_entitlements").update({ status: "revoked" }).eq("id", adminEnt.data?.id ?? "");
  check("Revoked member loses product course", (await ids(N.c, "lessons", "course_id", lockedCourseId)) === 0);
  const adminCourse = await A.c.from("courses").update({ description: "qa edit" }).eq("id", courseId).select();
  check("Admin can edit courses", (adminCourse.data ?? []).length === 1);

  // ---------- PROFILES / ENTITLEMENT VISIBILITY ----------
  check("Member reads own profile", (await ids(M.c, "profiles", "id", M.id)) === 1);
  check("Member cannot read another member profile", (await ids(M.c, "profiles", "id", N.id)) === 0);
  check("Admin reads member profiles", (await ids(A.c, "profiles", "id", M.id)) === 1);
  check("Member reads only own entitlements", ((await N.c.from("member_entitlements").select("user_id")).data ?? []).every((r) => r.user_id === N.id));
  check("Admin reads member entitlements", ((await A.c.from("member_entitlements").select("id").eq("user_id", M.id)).data ?? []).length >= 1);

  // ---------- PROGRESS ----------
  const lessonId = (await admin.from("lessons").select("id").eq("course_id", courseId).eq("status", "published").limit(1).single()).data!.id;
  const prog = await M.c.from("lesson_progress").insert({ org_id: ORG, course_id: courseId, lesson_id: lessonId, user_id: M.id, completed_at: new Date().toISOString() });
  check("Member records progress", !prog.error, prog.error?.message);
  const fresh = createClient(URL_, ANON, { auth: { persistSession: false } });
  await fresh.auth.signInWithPassword({ email: M.email, password: PW });
  check("Progress persists across sessions", (await ids(fresh, "lesson_progress", "lesson_id", lessonId)) === 1);
  const forged = await N.c.from("lesson_progress").insert({ org_id: ORG, course_id: courseId, lesson_id: lessonId, user_id: M.id });
  check("Member cannot write progress for someone else", !!forged.error);
  check("Other member cannot read that progress", (await ids(N.c, "lesson_progress", "lesson_id", lessonId)) === 0);
  check("Admin sees member progress", (await ids(A.c, "lesson_progress", "lesson_id", lessonId)) === 1);

  // ---------- DOWNLOADS / PODCAST ----------
  check("Entitled member reads collection files", (await ids(M.c, "download_files", "collection_id", collectionId)) === 1);
  check("Non-entitled member cannot read collection files", (await ids(N.c, "download_files", "collection_id", collectionId)) === 0);
  check("Signed-out cannot read collection files", (await ids(anon, "download_files", "collection_id", collectionId)) === 0);
  const pod = async (c: SupabaseClient, uid: string) => (await c.rpc("has_podcast_access", { _uid: uid, _org: ORG })).data;
  check("Member has podcast access (default free)", (await pod(N.c, N.id)) === true);
  check("Outsider has no podcast access", (await pod(X.c, X.id)) !== true);
  check("Outsider sees no podcast episodes", ((await X.c.from("podcast_episodes").select("id").eq("org_id", ORG)).data ?? []).length === 0);

  // ---------- SESSIONS / THERAPISTS ----------
  check("Member reads own session", (await ids(M.c, "sessions", "therapist_id", therapistId)) === 1);
  check("Other member cannot read the session", (await ids(N.c, "sessions", "therapist_id", therapistId)) === 0);
  check("Therapist reads assigned session", (await ids(T.c, "sessions", "therapist_id", therapistId)) === 1);
  check("Admin reads all sessions", (await ids(A.c, "sessions", "therapist_id", therapistId)) === 1);
  check("Signed-out reads no sessions", (await ids(anon, "sessions", "therapist_id", therapistId)) === 0);
  check("Member cannot read therapist rates", (await ids(M.c, "therapist_rates", "therapist_id", therapistId)) === 0);
  check("Therapist cannot read rates", (await ids(T.c, "therapist_rates", "therapist_id", therapistId)) === 0);
  check("Admin reads therapist rates", (await ids(A.c, "therapist_rates", "therapist_id", therapistId)) === 1);
  const memberSession = await M.c.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-forge-${tag}`, member_user_id: M.id, starts_at: new Date().toISOString(), status: "completed", source: "qa" });
  check("Member cannot create sessions", !!memberSession.error);

  // ---------- SECRETS ----------
  for (const [label, c] of [["member", M.c], ["admin", A.c], ["signed-out", anon]] as const) {
    const r = await c.from("ghl_connections").select("*");
    check(`GHL token table unreadable (${label})`, !!r.error || (r.data ?? []).length === 0);
  }
  check("Member cannot read webhook secret", ((await M.c.from("org_integrations").select("webhook_secret")).data ?? []).length === 0);

  // ---------- LEGACY WEBHOOK ----------
  const secret = (await admin.from("org_integrations").select("webhook_secret").eq("org_id", ORG).single()).data!.webhook_secret;
  const hook = (body: object, s = secret) => fetch("http://localhost:8080/api/public/ghl/webhook", { method: "POST", headers: { "content-type": "application/json", "x-webhook-secret": s }, body: JSON.stringify(body) }).then((r) => r.status);
  const legacy = { organization_identifier: "healing-broken-trust", email: N.email, course_identifier: locked.slug, action: "grant_access" };
  check("Webhook rejects wrong secret", (await hook(legacy, "wrong")) === 401);
  check("Legacy course grant accepted", (await hook(legacy)) === 200);
  check("Legacy grant unlocks lessons", (await ids(N.c, "lessons", "course_id", lockedCourseId)) === 3);
  await hook(legacy);
  check("Repeat grant does not duplicate enrollment", ((await admin.from("course_enrollments").select("id").eq("user_id", N.id).eq("course_id", lockedCourseId)).data ?? []).length === 1);
  check("Legacy remove accepted", (await hook({ ...legacy, action: "remove_access" })) === 200);
  check("Legacy remove revokes lessons", (await ids(N.c, "lessons", "course_id", lockedCourseId)) === 0);
} catch (e) {
  check("Suite ran without crashing", false, String(e));
} finally {
  // ---------- CLEANUP ----------
  if (users.length) {
    await admin.from("sessions").delete().like("ghl_appointment_id", `qa-%-${tag}`);
    await admin.from("sessions").delete().eq("ghl_appointment_id", `qa-appt-${tag}`);
    await admin.from("ghl_outbox").delete().in("user_id", users);
    await admin.from("session_credit_ledger").delete().in("user_id", users);
    await admin.from("lesson_progress").delete().in("user_id", users);
    await admin.from("course_enrollments").delete().in("user_id", users);
    await admin.from("member_entitlements").delete().in("user_id", users);
    await admin.from("org_members").delete().in("user_id", users);
  }
  if (emails.length) {
    await admin.from("integration_logs").delete().in("email", emails);
    await admin.from("webhook_events").delete().in("email", emails);
  }
  if (therapistId) { await admin.from("therapist_rates").delete().eq("therapist_id", therapistId); await admin.from("therapists").delete().eq("id", therapistId); }
  if (productId) { await admin.from("product_courses").delete().eq("product_id", productId); await admin.from("product_collections").delete().eq("product_id", productId); await admin.from("products").delete().eq("id", productId); }
  if (collectionId) { await admin.from("download_files").delete().eq("collection_id", collectionId); await admin.from("download_collections").delete().eq("id", collectionId); }
  for (const id of [courseId, lockedCourseId].filter(Boolean)) {
    await admin.from("lessons").delete().eq("course_id", id);
    await admin.from("modules").delete().eq("course_id", id);
    await admin.from("courses").delete().eq("id", id);
  }
  for (const id of users) { await admin.from("profiles").delete().eq("id", id); await admin.auth.admin.deleteUser(id); }
  const leftUsers = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.filter((u) => u.email?.includes(tag)).length;
  const leftCourses = ((await admin.from("courses").select("id").like("slug", `%-${tag}`)).data ?? []).length;
  check("Cleanup left no QA users or courses", leftUsers === 0 && leftCourses === 0);
}

for (const [n, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${info ? `  (${info})` : ""}`);
const passed = results.filter((r) => r[1]).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
