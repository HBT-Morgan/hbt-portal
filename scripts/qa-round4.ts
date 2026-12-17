/**
 * Credit lots, pricing, no-shows, reminder privacy, workshop attendance, Healing Guide consent/programs source, avatar privacy.
 * HBT only, disposable fixtures with random passwords, deleted at the end. Never calls real GHL or AI.
 * Run: bun scripts/qa-round4.ts (needs service-role env).
 */
import { elevate } from "./qa-mfa";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { bookCore, cancelCore } from "../src/lib/scheduling/booking.server";
import { applyProductAccess, derivedUnitPrice } from "../src/lib/ghl/service.server";
import { buildProgramsText } from "../src/lib/mend/programs.server";
import { countdown, joinState } from "../src/components/portal/SessionReminder";
import { DEFAULT_PRICING, dollars, unitPriceFor } from "../src/lib/credits";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(16).toString("hex") + "A!";
const users: string[] = [];
const therapists: string[] = [];
let ghlCalls = 0;
const deps = { fetch: (async () => { ghlCalls++; return new Response("{}", { status: 500 }); }) as unknown as typeof fetch };
const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;
const allDays = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, [["00:00", "23:59"]]]));

async function mkUser(label: string, role: "member" | "client_admin") {
  const email = `qa-r4-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: PW, email_confirm: true })).data.user!;
  users.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label });
  await admin.from("org_members").insert({ org_id: ORG, user_id: u.id, role });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password: PW }); await elevate(c);
  return { id: u.id, c };
}
const balance = async (uid: string) => ((await admin.from("session_credit_ledger").select("delta").eq("user_id", uid)).data ?? []).reduce((s, r) => s + r.delta, 0);
async function mkSession(member: string, therapist: string, startsAt: Date, status = "booked") {
  const { data, error } = await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-r4-${randomBytes(6).toString("hex")}`, member_user_id: member, therapist_id: therapist, starts_at: startsAt.toISOString(), ends_at: new Date(startsAt.getTime() + 3600e3).toISOString(), status, source: "portal", provider: "simulated", is_test: true }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

try {
  // ---------- pure pricing / reminder ----------
  check("1–4 sessions use list price", unitPriceFor(DEFAULT_PRICING, 4) === 49900);
  check("5+ sessions use pack price", unitPriceFor(DEFAULT_PRICING, 5) === 47000);
  check("dollar formatting", dollars(149700) === "$1,497", dollars(149700));
  const t0 = Date.parse("2027-01-01T15:00:00Z");
  const s = { starts_at: "2027-01-01T15:00:00Z", ends_at: "2027-01-01T16:00:00Z", has_link: true, join_url: null };
  check("join waits until 10 minutes before", joinState(s, t0 - 11 * 60e3) === "waiting");
  check("join opens in window when link returned", joinState({ ...s, join_url: "https://x.example/j" }, t0 - 5 * 60e3) === "open");
  check("no link → therapist will send it", joinState({ ...s, has_link: false }, t0 - 5 * 60e3) === "missing");
  check("countdown shows seconds in final hour", /\d+m \d{2}s/.test(countdown(30 * 60e3)));
  check("countdown shows days when far", countdown(2 * 86400e3 + 3600e3).startsWith("2d"));

  // ---------- fixtures ----------
  const A = await mkUser("member-a", "member");
  const B = await mkUser("member-b", "member");
  const ADM = await mkUser("admin", "client_admin");
  const { data: th, error: thErr } = await admin.from("therapists").insert({ org_id: ORG, display_name: `QA R4 ${tag}`, active: true, is_mock: true, weekly_hours: allDays, timezone: "America/New_York", session_minutes: 60, buffer_minutes: 0, min_notice_hours: 24, max_days_out: 30 }).select("id").single();
  if (thErr) throw thErr;
  therapists.push(th.id);
  const { data: therapy } = await admin.from("products").select("id, session_credits").eq("org_id", ORG).eq("slug", "therapy-session").single();

  // ---------- lots + webhook ----------
  check("derived price 5 → pack", (await derivedUnitPrice(admin as never, ORG, 5)) === 47000);
  check("derived price 2 → list", (await derivedUnitPrice(admin as never, ORG, 2)) === 49900);
  const evOld = `qa-r4-old-${tag}`, evNew = `qa-r4-new-${tag}`;
  const g1 = await applyProductAccess(admin as never, { orgId: ORG, userId: A.id, productId: therapy!.id, productCredits: 1, action: "grant_access", credits: 1, source: "ghl", eventId: evOld, unitPriceCents: null });
  const g2 = await applyProductAccess(admin as never, { orgId: ORG, userId: A.id, productId: therapy!.id, productCredits: 1, action: "grant_access", credits: 5, source: "ghl", eventId: evNew, unitPriceCents: null });
  const g2b = await applyProductAccess(admin as never, { orgId: ORG, userId: A.id, productId: therapy!.id, productCredits: 1, action: "grant_access", credits: 5, source: "ghl", eventId: evNew, unitPriceCents: null });
  check("purchases add separate lots", g1.creditDelta === 1 && g2.creditDelta === 5);
  check("repeated event_id is ignored", g2b.creditDelta === 0 && (await balance(A.id)) === 6, String(await balance(A.id)));
  const { data: lots } = await admin.from("session_credit_lots").select("quantity, unit_price_cents").eq("user_id", A.id).order("created_at");
  check("lot prices derived from quantity", lots?.[0]?.unit_price_cents === 49900 && lots?.[1]?.unit_price_cents === 47000, JSON.stringify(lots));
  const explicit = await applyProductAccess(admin as never, { orgId: ORG, userId: B.id, productId: therapy!.id, productCredits: 1, action: "grant_access", credits: 2, source: "ghl", eventId: `qa-r4-b-${tag}`, unitPriceCents: 45000 });
  const { data: bLot } = await admin.from("session_credit_lots").select("unit_price_cents").eq("user_id", B.id).single();
  check("explicit unit_price is stored", explicit.creditDelta === 2 && bLot?.unit_price_cents === 45000);
  const aOwn = await A.c.from("session_credit_lots").select("id");
  check("member sees only own lots", (aOwn.data ?? []).length === 2, String(aOwn.data?.length));

  // ---------- FIFO + refunds ----------
  const day = new Date(); day.setUTCHours(15, 0, 0, 0);
  const slot = (d: number) => new Date(day.getTime() + d * 86400e3).toISOString();
  const b1 = await bookCore(admin as never, { orgId: ORG, userId: A.id, therapistId: th.id, startsAt: slot(3), consume: true, isTest: true }, deps);
  const s1 = (await admin.from("sessions").select("session_price_cents").eq("id", b1.sessionId).single()).data;
  check("first booking uses oldest lot ($499)", s1?.session_price_cents === 49900, JSON.stringify(s1));
  const b2 = await bookCore(admin as never, { orgId: ORG, userId: A.id, therapistId: th.id, startsAt: slot(4), consume: true, isTest: true }, deps);
  const s2 = (await admin.from("sessions").select("session_price_cents").eq("id", b2.sessionId).single()).data;
  check("next booking uses pack lot ($470)", s2?.session_price_cents === 47000, JSON.stringify(s2));
  await cancelCore(admin as never, { sessionId: b1.sessionId, userId: A.id, asAdmin: false }, deps);
  const refund = (await admin.from("session_credit_ledger").select("lot_id").eq("dedupe_key", `refund:${b1.sessionId}`).maybeSingle()).data;
  const bookLedger = (await admin.from("session_credit_ledger").select("lot_id").eq("dedupe_key", `book:${b1.sessionId}`).maybeSingle()).data;
  check("cancel >24h refunds to the same lot", !!refund && refund.lot_id === bookLedger?.lot_id);
  check("balance after book/book/cancel", (await balance(A.id)) === 5, String(await balance(A.id)));
  check("simulated calendar never called GHL", ghlCalls === 0, String(ghlCalls));

  // ---------- no-show + reversal ----------
  const past = await mkSession(A.id, th.id, new Date(Date.now() - 3 * 86400e3));
  await admin.from("session_credit_ledger").insert({ org_id: ORG, user_id: A.id, delta: -1, reason: "booking", session_id: past, lot_id: bookLedger!.lot_id, dedupe_key: `book:${past}`, is_test: true });
  const before = await balance(A.id);
  const mark = await ADM.c.from("sessions").update({ status: "no_show" }).eq("id", past);
  const marked = (await admin.from("sessions").select("no_show_marked_by, no_show_marked_at").eq("id", past).single()).data;
  check("no-show records who and when", !mark.error && marked?.no_show_marked_by === ADM.id && !!marked?.no_show_marked_at, mark.error?.message);
  check("no-show forfeits credit", (await balance(A.id)) === before);
  const log = (await ADM.c.from("session_status_log").select("to_status").eq("session_id", past)).data ?? [];
  check("no-show is logged", log.some((l) => l.to_status === "no_show"));
  check("member cannot read status log", ((await A.c.from("session_status_log").select("id").eq("session_id", past)).data ?? []).length === 0);
  check("member cannot reverse a no-show", !!(await A.c.rpc("reverse_no_show", { _session: past, _note: "x" })).error);
  const rev = await ADM.c.rpc("reverse_no_show", { _session: past, _note: "QA reversal" });
  check("admin reversal restores credit", !rev.error && (await balance(A.id)) === before + 1, rev.error?.message);
  const revLog = (await admin.from("session_status_log").select("note").eq("session_id", past).order("created_at", { ascending: false }).limit(1)).data?.[0];
  check("reversal note is logged", revLog?.note === "QA reversal");
  const outbox = (await admin.from("ghl_outbox").select("id").eq("event", "session_no_show").eq("user_id", A.id)).data ?? [];
  check("test no-shows don't queue GHL events", outbox.length === 0);

  // ---------- reminder link privacy ----------
  await admin.from("therapist_links").upsert({ therapist_id: th.id, org_id: ORG, meeting_url: "https://meet.qa.invalid/room" });
  const next = (await A.c.rpc("my_next_session")).data?.[0];
  check("reminder returns next session", next?.session_id === b2.sessionId, JSON.stringify(next));
  check("join link hidden before window", next?.has_link === true && next?.join_url === null);
  const soon = await mkSession(B.id, th.id, new Date(Date.now() + 5 * 60e3));
  const nb = (await B.c.rpc("my_next_session")).data?.[0];
  check("join link available 10 minutes before", nb?.session_id === soon && nb?.join_url === "https://meet.qa.invalid/room", JSON.stringify(nb));
  check("member cannot read therapist links", ((await A.c.from("therapist_links").select("meeting_url")).data ?? []).length === 0);

  // ---------- workshop attendance ----------
  const { data: ws } = await admin.from("program_events").select("id").eq("org_id", ORG).eq("title", "Live Couples Workshop").single();
  const { data: wdate } = await admin.from("event_dates").select("id").eq("event_id", ws!.id).eq("status", "open").gte("starts_on", new Date().toISOString().slice(0, 10)).order("starts_on").limit(1).single();
  const { data: couple } = await admin.from("products").select("id").eq("org_id", ORG).eq("slug", "couple-program").single();
  await admin.from("member_entitlements").insert({ org_id: ORG, user_id: B.id, product_id: couple!.id, status: "active", source: "manual" });
  check("attendance is required", !!(await B.c.rpc("request_workshop_date", { _event: ws!.id, _date: wdate!.id, _attendance: "beach" })).error);
  const req = await B.c.rpc("request_workshop_date", { _event: ws!.id, _date: wdate!.id, _attendance: "in_person" });
  const reg = (await admin.from("event_registrations").select("attendance, status").eq("user_id", B.id).single()).data;
  check("attendance stored with request", !req.error && reg?.attendance === "in_person" && reg?.status === "requested", req.error?.message);
  const wsEvent = (await admin.from("ghl_outbox").select("payload, status").eq("user_id", B.id).eq("event", "workshop_date_requested").single()).data;
  check("outbox event carries attendance", (wsEvent?.payload as { attendance?: string })?.attendance === "in_person");
  check("venue readable by members", !!(await A.c.from("workshop_venue").select("name").eq("org_id", ORG).maybeSingle()).data);
  check("members cannot edit venue", ((await A.c.from("workshop_venue").update({ note: "x" }).eq("org_id", ORG).select("org_id")).data ?? []).length === 0);

  // ---------- Healing Guide ----------
  check("Healing Guide free for every member", (await A.c.rpc("mend_has_access", { _uid: A.id, _org: ORG })).data === true);
  check("no consent before accepting", (await A.c.rpc("mend_has_consent", { _uid: A.id, _org: ORG })).data === false);
  const { data: ms } = await admin.from("mend_settings").select("privacy_version").eq("org_id", ORG).single();
  await A.c.from("mend_consents").insert({ org_id: ORG, user_id: A.id, version: ms!.privacy_version });
  check("consent recorded for current version", (await A.c.rpc("mend_has_consent", { _uid: A.id, _org: ORG })).data === true);
  check("member cannot record consent for others", !!(await A.c.from("mend_consents").insert({ org_id: ORG, user_id: B.id, version: ms!.privacy_version })).error);
  check("member cannot read others' consents", ((await B.c.from("mend_consents").select("user_id").eq("user_id", A.id)).data ?? []).length === 0);
  const text = await buildProgramsText(admin, ORG);
  check("programs source uses real products", text.includes("Couples Program Bundle") && text.includes("$4,997"));
  check("programs source reflects per-therapist session pricing",text.includes('with the therapist it was bought for')&&!text.includes('$499'));
  check("programs source never includes join links", !/zoom\.us|meet\.qa\.invalid|join_url/i.test(text));
  check("programs source has no member data", !users.some((u) => text.includes(u)) && !text.includes("@hbt.example"));
  const { data: thread } = await A.c.from("mend_threads").insert({ org_id: ORG, user_id: A.id, title: "QA" }).select("id").single();
  check("admins cannot read member chats", ((await ADM.c.from("mend_threads").select("id").eq("id", thread!.id)).data ?? []).length === 0);
  await A.c.from("mend_threads").delete().eq("user_id", A.id).eq("org_id", ORG);
  check("member can delete all chat history", ((await admin.from("mend_threads").select("id").eq("user_id", A.id)).data ?? []).length === 0);

  // ---------- avatars ----------
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const up = await A.c.storage.from("avatars").upload(`${A.id}/qa.png`, png, { contentType: "image/png" });
  check("member uploads own avatar", !up.error, up.error?.message);
  check("member cannot upload into another folder", !!(await A.c.storage.from("avatars").upload(`${B.id}/qa.png`, png, { contentType: "image/png" })).error);
  check("others cannot read the avatar", !!(await B.c.storage.from("avatars").createSignedUrl(`${A.id}/qa.png`, 60)).error);
  check("owner can read own avatar", !(await A.c.storage.from("avatars").createSignedUrl(`${A.id}/qa.png`, 60)).error);
  check("support contact readable by members", !!(await A.c.from("support_contact").select("discovery_label").eq("org_id", ORG).maybeSingle()).data);
} catch (e) {
  check("script error", false, e instanceof Error ? e.message : String(e));
} finally {
  for (const u of users) await admin.storage.from("avatars").remove([`${u}/qa.png`]);
  if (users.length) {
    await admin.from("ghl_outbox").delete().in("user_id", users);
    await admin.from("event_registrations").delete().in("user_id", users);
    await admin.from("member_entitlements").delete().in("user_id", users);
    await admin.from("mend_consents").delete().in("user_id", users);
    await admin.from("mend_threads").delete().in("user_id", users);
    await admin.from("session_credit_ledger").delete().in("user_id", users);
    await admin.from("sessions").delete().in("member_user_id", users);
    await admin.from("session_credit_lots").delete().in("user_id", users);
  }
  if (therapists.length) { await admin.from("sessions").delete().in("therapist_id", therapists); await admin.from("therapists").delete().in("id", therapists); }
  for (const u of users) { await admin.from("org_members").delete().eq("user_id", u); await admin.from("profiles").delete().eq("id", u); await admin.auth.admin.deleteUser(u); }
}
let pass = 0;
for (const [n, ok, info] of results) { if (ok) pass++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `  (${info})` : ""}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
