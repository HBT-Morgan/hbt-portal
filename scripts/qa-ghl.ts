/**
 * GHL foundation QA: mocked GHL client, webhook v2 idempotency, credit ledger, appointments mirror,
 * sessions RLS (member/therapist/admin), token secrecy, outbox retry/backoff/dead-letter, progress events.
 * Run: bun scripts/qa-ghl.ts (needs service-role env + dev server on :8080). Cleans up after itself.
 */
import { elevate } from "./qa-mfa";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { createGhlClient, normalizeAppointment, renderTag, backoffSeconds, MAX_OUTBOX_ATTEMPTS } from "../src/lib/ghl/client.server";
import { encryptToken, decryptToken } from "../src/lib/ghl/crypto.server";
import { processOutbox, ensureContact } from "../src/lib/ghl/service.server";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const BASE = "http://localhost:8080";
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(16).toString("hex") + "A!";
const created: string[] = [];
let qaCourse: string | null = null;

async function mkUser(label: string, role: "member" | "client_admin", orgId: string) {
  const email = `qa-ghl-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: PW, email_confirm: true })).data.user!;
  created.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label });
  await admin.from("org_members").insert({ org_id: orgId, user_id: u.id, role, ghl_contact_id: `c-${label}-${tag}` });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password: PW }); await elevate(c);
  return { id: u.id, email, c };
}

// ---------- unit checks with a mocked GHL ----------
{
  const calls: { url: string; init: RequestInit }[] = [];
  const mock = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/contacts/search/duplicate")) return new Response(JSON.stringify({ contact: { id: "existing-1" } }));
    if (url.includes("/locations/")) return new Response(JSON.stringify({ location: { id: "L", name: "HBT" } }));
    return new Response(JSON.stringify({ message: "nope" }), { status: 403 });
  }) as unknown as typeof fetch;
  const logs: string[] = [];
  const g = createGhlClient({ token: "pit-secret-123", locationId: "L", fetch: mock, onCall: (l) => { logs.push(JSON.stringify(l)); } });
  await g.getLocation();
  const h = calls[0]!.init.headers as Record<string, string>;
  check("GHL client sends Version 2021-07-28 + Bearer", h["Version"] === "2021-07-28" && h["Authorization"] === "Bearer pit-secret-123");
  check("GHL call logs never include the token", !logs.join("").includes("pit-secret"));
  check("findContactByEmail returns existing contact", (await g.findContactByEmail("a@b.c"))?.id === "existing-1");
  let threw = false; try { await g.listCalendars(); } catch { threw = true; }
  check("GHL HTTP errors throw and are logged as error", threw && logs.at(-1)!.includes('"status":"error"'));
  check("renderTag fills placeholders", renderTag("portal: completed {course}", { course: "masterclass" }) === "portal: completed masterclass");
  check("Backoff grows and caps", backoffSeconds(1) === 60 && backoffSeconds(3) === 240 && backoffSeconds(50) === 21600);
  const n1 = normalizeAppointment({ type: "AppointmentCreate", appointment: { id: "a1", calendarId: "cal", contactId: "ct", appointmentStatus: "showed", startTime: "2026-01-01T10:00:00Z", notes: "secret" } });
  check("Native appointment normalized (showed→completed)", n1?.appointmentId === "a1" && n1.calendarId === "cal" && n1.status === "completed" && !JSON.stringify(n1).includes("secret"));
  const n2 = normalizeAppointment({ contact_id: "ct", calendar: { id: "cal2", appointmentId: "a2", startTime: "2026-01-01T10:00:00Z", appoinmentStatus: "noshow" } });
  check("Workflow appointment normalized (noshow)", n2?.appointmentId === "a2" && n2.calendarId === "cal2" && n2.status === "no_show");
  check("Deleted appointment → cancelled", normalizeAppointment({ type: "AppointmentDelete", appointment: { id: "a3" } })?.status === "cancelled");
  const enc = await encryptToken("pit-abc");
  check("Token encryption round-trips and hides plaintext", !enc.includes("pit-abc") && (await decryptToken(enc)) === "pit-abc");
}

const { data: hbt } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = hbt!.id;
const secret = (await admin.from("org_integrations").select("webhook_secret").eq("org_id", ORG).single()).data!.webhook_secret;
const { data: prevConn } = await admin.from("ghl_connections").select("*").eq("org_id", ORG).maybeSingle();
const post = (path: string, body: object, s = secret) =>
  fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", "x-webhook-secret": s }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

const product = (await admin.from("products").insert({ org_id: ORG, slug: `qa-credits-${tag}`, name: "QA credits", session_credits: 3 }).select().single()).data!;
const member = await mkUser("member", "member", ORG);
const other = await mkUser("other", "member", ORG);
const therapistUser = await mkUser("therapist", "member", ORG);
const orgAdmin = await mkUser("admin", "client_admin", ORG);
const anon = createClient(URL_, ANON, { auth: { persistSession: false } });

try {
  // ---------- webhook v2 ----------
  const base = { email: member.email, product_identifier: product.slug, action: "grant_access" };
  check("v2 wrong secret rejected", (await post("/api/public/ghl/webhook", base, "nope")).status === 401);
  check("v2 unknown product → 404", (await post("/api/public/ghl/webhook", { ...base, product_identifier: "nope-" + tag })).status === 404);
  const g1 = await post("/api/public/ghl/webhook", base);
  const g2 = await post("/api/public/ghl/webhook", base);
  const ents = (await admin.from("member_entitlements").select("id, status").eq("product_id", product.id).eq("user_id", member.id)).data ?? [];
  const bal = async (uid: string) => ((await admin.from("session_credit_ledger").select("delta").eq("user_id", uid).eq("org_id", ORG)).data ?? []).reduce((s, r) => s + r.delta, 0);
  check("v2 grant succeeds", g1.status === 200 && g1.body.ok, JSON.stringify(g1.body));
  check("v2 repeated grant: one entitlement, credits not doubled", g2.body.changed === false && ents.length === 1 && (await bal(member.id)) === 3);
  const e1 = await post("/api/public/ghl/webhook", { ...base, action: "remove_access", event_id: `ev-${tag}` });
  const e2 = await post("/api/public/ghl/webhook", { ...base, action: "remove_access", event_id: `ev-${tag}` });
  check("v2 remove revokes + deducts credits", e1.body.ok && (await bal(member.id)) === 0 && (await admin.from("member_entitlements").select("status").eq("id", ents[0]!.id).single()).data!.status === "revoked");
  check("v2 duplicate event_id ignored", e2.body.duplicate === true);
  await post("/api/public/ghl/webhook", { ...base, session_credits: 5, event_id: `ev2-${tag}` });
  check("v2 session_credits override applied once", (await bal(member.id)) === 5);
  const m1 = await member.c.from("session_credit_ledger").select("delta");
  const m2 = await other.c.from("session_credit_ledger").select("delta").eq("user_id", member.id);
  check("Member reads own credit ledger only", (m1.data ?? []).length >= 3 && (m2.data ?? []).length === 0);
  const rpc = await member.c.rpc("session_credit_balance", { _org: ORG });
  check("session_credit_balance returns own balance", rpc.data === 5);
  const forge = await member.c.from("session_credit_ledger").insert({ org_id: ORG, user_id: member.id, delta: 100, reason: "forged" });
  check("Member cannot add own credits", !!forge.error);
  const newEmail = `qa-ghl-new-${tag}@hbt.example`;
  const nw = await post("/api/public/ghl/webhook", { ...base, email: newEmail });
  if (nw.body.user_id) created.push(nw.body.user_id);
  const q = await admin.from("ghl_outbox").select("id").eq("user_id", nw.body.user_id).eq("event", "contact_sync");
  check("New webhook member gets a queued contact sync", (q.data ?? []).length === 1);

  // ---------- token secrecy ----------
  await admin.from("ghl_connections").upsert({ org_id: ORG, location_id: "QALOC", token_ciphertext: await encryptToken("pit-qa"), token_last4: "-qa" });
  for (const [who, c] of [["anon", anon], ["member", member.c], ["admin", orgAdmin.c]] as const) {
    const r = await c.from("ghl_connections").select("*");
    check(`${who} cannot read GHL token table`, !!r.error || (r.data ?? []).length === 0);
    const w = await c.from("ghl_connections").update({ location_id: "x" }).eq("org_id", ORG).select();
    check(`${who} cannot write GHL token table`, !!w.error || (w.data ?? []).length === 0);
  }
  for (const t of ["webhook_receipts", "rate_limits"]) check(`Admin cannot read ${t}`, (await orgAdmin.c.from(t).select("*")).data?.length ? false : true);
  const rpcAttempt = await member.c.rpc("enqueue_ghl_event", { _org: ORG, _user: member.id, _event: "x", _payload: {}, _dedupe: null });
  check("Clients cannot call enqueue_ghl_event", !!rpcAttempt.error);

  // ---------- outbox ----------
  await admin.from("ghl_connections").delete().eq("org_id", ORG);
  const ob = (await admin.from("ghl_outbox").insert({ org_id: ORG, user_id: member.id, event: "portal_account_activated", dedupe_key: `qa-${tag}` }).select().single()).data!;
  let st = await processOutbox(admin as never, { ids: [ob.id] });
  let row = (await admin.from("ghl_outbox").select("*").eq("id", ob.id).single()).data!;
  check("Outbox holds events when not connected", st.notConnected && row.status === "pending" && row.attempts === 0);
  await admin.from("ghl_connections").insert({ org_id: ORG, location_id: "QALOC", token_ciphertext: await encryptToken("pit-qa"), token_last4: "-qa" });
  const failing = (async () => new Response(JSON.stringify({ message: "boom" }), { status: 500 })) as unknown as typeof fetch;
  st = await processOutbox(admin as never, { ids: [ob.id], fetch: failing });
  row = (await admin.from("ghl_outbox").select("*").eq("id", ob.id).single()).data!;
  check("Failed send retries with backoff", row.status === "pending" && row.attempts === 1 && new Date(row.next_attempt_at).getTime() > Date.now() + 30_000);
  await admin.from("ghl_outbox").update({ attempts: MAX_OUTBOX_ATTEMPTS - 1 }).eq("id", ob.id);
  await processOutbox(admin as never, { ids: [ob.id], fetch: failing });
  row = (await admin.from("ghl_outbox").select("*").eq("id", ob.id).single()).data!;
  check("Dead-letter after max attempts", row.status === "dead");
  const tagsSent: string[] = [];
  const ok = (async (url: string, init: RequestInit) => {
    if (url.includes("/tags")) tagsSent.push(String(init.body));
    return new Response(JSON.stringify({ contact: { id: "x" } }));
  }) as unknown as typeof fetch;
  await processOutbox(admin as never, { ids: [ob.id], fetch: ok });
  row = (await admin.from("ghl_outbox").select("*").eq("id", ob.id).single()).data!;
  check("Retry of dead event succeeds and applies mapped tags", row.status === "done" && tagsSent.some((t) => t.includes("portal: activated")));
  const logs = (await admin.from("integration_logs").select("error, type").eq("outbox_id", ob.id)).data ?? [];
  check("Outbound calls logged without token", logs.length > 0 && !JSON.stringify(logs).includes("pit-qa"));
  check("Admin can read activity log; member cannot", ((await orgAdmin.c.from("integration_logs").select("id").limit(1)).data ?? []).length === 1 && ((await member.c.from("integration_logs").select("id")).data ?? []).length === 0);
  let creates = 0;
  const dupCheck = (async (url: string) => {
    if (url.includes("search/duplicate")) return new Response(JSON.stringify({ contact: { id: "found-1" } }));
    if (url.endsWith("/contacts/")) creates++;
    return new Response(JSON.stringify({ contact: { id: "new" } }));
  }) as unknown as typeof fetch;
  await admin.from("org_members").update({ ghl_contact_id: null }).eq("org_id", ORG).eq("user_id", other.id);
  const g = createGhlClient({ token: "t", locationId: "L", fetch: dupCheck });
  const cid = await ensureContact(admin as never, g, ORG, other.id);
  check("Contact sync searches first, never duplicates", cid === "found-1" && creates === 0);

  // ---------- progress events ----------
  const { data: crs } = await admin.from("courses").insert({ org_id: ORG, slug: `qa-ghl-course-${tag}`, title: `QA course ${tag}`, status: "published", show_when_locked: false, position: 999 }).select("id, slug").single();
  qaCourse = crs!.id;
  const { data: qmod } = await admin.from("modules").insert({ org_id: ORG, course_id: crs!.id, title: "QA module", position: 0 }).select("id").single();
  await admin.from("lessons").insert([0, 1].map((i) => ({ org_id: ORG, course_id: crs!.id, module_id: qmod!.id, title: `QA lesson ${i}`, status: "published" as const, position: i, video_type: "none" as const })));
  const { data: les } = await admin.from("lessons").select("id").eq("course_id", crs!.id).eq("status", "published");
  await admin.from("course_enrollments").insert({ org_id: ORG, course_id: crs!.id, user_id: other.id, access_status: "active", access_source: "manual" });
  for (const l of les ?? []) await other.c.from("lesson_progress").insert({ org_id: ORG, course_id: crs!.id, lesson_id: l.id, user_id: other.id, completed_at: new Date().toISOString() });
  const evs = ((await admin.from("ghl_outbox").select("event").eq("user_id", other.id)).data ?? []).map((e) => e.event);
  check("Progress emits course_started / lesson_completed / course_completed", evs.includes("course_started") && evs.includes("lesson_completed") && evs.includes("course_completed"), evs.join(","));
  const dl = await other.c.rpc("record_download_access", { _file: "00000000-0000-0000-0000-000000000000" });
  check("record_download_access rejects files without access", !!dl.error);

  // ---------- appointments + sessions RLS ----------
  const th = (await admin.from("therapists").insert({ org_id: ORG, user_id: therapistUser.id, display_name: "QA Therapist", ghl_user_id: `u-${tag}`, ghl_calendar_id: `cal-${tag}` }).select().single()).data!;
  check("Appointment webhook wrong secret rejected", (await post("/api/public/ghl/appointments", { appointment: { id: "z" } }, "bad")).status === 401);
  const a1 = await post("/api/public/ghl/appointments", { type: "AppointmentCreate", appointment: { id: `appt-a-${tag}`, calendarId: `cal-${tag}`, assignedUserId: `u-${tag}`, contactId: `c-member-${tag}`, appointmentStatus: "confirmed", startTime: "2026-11-01T15:00:00Z", endTime: "2026-11-01T15:50:00Z", notes: "PRIVATE" } });
  await post("/api/public/ghl/appointments", { type: "AppointmentCreate", appointment: { id: `appt-b-${tag}`, calendarId: "other-cal", contactId: `c-other-${tag}`, startTime: "2026-11-02T15:00:00Z" } });
  check("Appointment create mirrored with member + therapist", a1.body.ok && a1.body.member_matched, JSON.stringify(a1.body));
  await post("/api/public/ghl/appointments", { contact_id: `c-member-${tag}`, calendar: { id: `cal-${tag}`, appointmentId: `appt-a-${tag}`, appoinmentStatus: "showed" } });
  const sa = (await admin.from("sessions").select("*").eq("ghl_appointment_id", `appt-a-${tag}`).single()).data!;
  check("Status update (showed → completed), single row, start kept", sa.status === "completed" && sa.therapist_id === th.id && sa.starts_at.startsWith("2026-11-01"));
  check("No notes stored on sessions", !JSON.stringify(sa).includes("PRIVATE"));
  const ms = (await member.c.from("sessions").select("ghl_appointment_id")).data ?? [];
  const os = (await other.c.from("sessions").select("ghl_appointment_id")).data ?? [];
  const ts = (await therapistUser.c.from("sessions").select("ghl_appointment_id")).data ?? [];
  const as = (await orgAdmin.c.from("sessions").select("ghl_appointment_id").like("ghl_appointment_id", `%${tag}`)).data ?? [];
  check("Member reads only own sessions", ms.length === 1 && ms[0]!.ghl_appointment_id === `appt-a-${tag}`);
  check("Other member sees own session only", os.every((s) => s.ghl_appointment_id === `appt-b-${tag}`));
  check("Therapist reads only assigned sessions", ts.length === 1 && ts[0]!.ghl_appointment_id === `appt-a-${tag}`);
  check("Admin reads all sessions", as.length === 2);
  check("Member cannot write sessions", !!(await member.c.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `forge-${tag}`, starts_at: new Date().toISOString() })).error);
  const rate = await orgAdmin.c.from("therapist_rates").insert({ org_id: ORG, therapist_id: th.id, rate_type: "per_session", amount: 90 }).select().single();
  check("Admin can set therapist rates", !rate.error);
  check("Therapist cannot read rates", ((await therapistUser.c.from("therapist_rates").select("id")).data ?? []).length === 0);
  check("Member cannot read rates", ((await member.c.from("therapist_rates").select("id")).data ?? []).length === 0);
  const ev = ((await admin.from("ghl_outbox").select("event").eq("user_id", member.id)).data ?? []).map((e) => e.event);
  check("Session events queued (booked, completed)", ev.includes("session_booked") && ev.includes("session_completed"));

  // ---------- legacy redirect ----------
  const red = await fetch(BASE + "/o/healing-broken-trust/podcast?platform=spotify&ep=7", { redirect: "manual" });
  check("Legacy /o/... podcast link redirects keeping query", [301, 302, 307, 308].includes(red.status) && (red.headers.get("location") ?? "").includes("/podcast?platform=spotify&ep=7"), `${red.status} ${red.headers.get("location")}`);
} finally {
  await admin.from("sessions").delete().like("ghl_appointment_id", `%${tag}`);
  await admin.from("therapists").delete().eq("org_id", ORG).like("display_name", "QA Therapist");
  await admin.from("ghl_outbox").delete().in("user_id", created);
  await admin.from("ghl_outbox").delete().eq("dedupe_key", `qa-${tag}`);
  await admin.from("session_credit_ledger").delete().in("user_id", created);
  await admin.from("member_entitlements").delete().in("user_id", created);
  await admin.from("course_enrollments").delete().in("user_id", created);
  await admin.from("lesson_progress").delete().in("user_id", created);
  await admin.from("webhook_receipts").delete().like("event_id", `%${tag}`);
  await admin.from("products").delete().eq("id", product.id);
  if (qaCourse) await admin.from("courses").delete().eq("id", qaCourse);
  await admin.from("org_members").delete().in("user_id", created);
  await admin.from("integration_logs").delete().like("email", `qa-ghl-%${tag}%`);
  await admin.from("ghl_connections").delete().eq("org_id", ORG);
  if (prevConn) await admin.from("ghl_connections").insert(prevConn);
  for (const id of created) { await admin.from("profiles").delete().eq("id", id); await admin.auth.admin.deleteUser(id); }
}

for (const [n, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `  (${info})` : ""}`);
const passed = results.filter((r) => r[1]).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
