/**
 * Booking + payroll + offers QA (HBT only). Disposable fixtures with random passwords; everything is deleted at the end.
 * Never calls the real GHL API: a counting mock fetch is injected and must stay at 0 for the simulated calendar.
 * Run: bun scripts/qa-booking.ts (needs service-role env).
 */
import { elevate } from "./qa-mfa";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { bookCore, cancelCore, listSlotsCore, rescheduleCore, providerKind } from "../src/lib/scheduling/booking.server";
import { splitCents, summarize } from "../src/lib/payroll";
import { generateSlots } from "../src/lib/scheduling/time";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const PW = randomBytes(16).toString("hex") + "A!";
const users: string[] = [];
const therapists: string[] = [];
let ghlCalls = 0;
const mockFetch = (async () => { ghlCalls++; return new Response("{}", { status: 500 }); }) as unknown as typeof fetch;
const deps = { fetch: mockFetch };

const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;

async function mkUser(label: string, role: "member" | "client_admin") {
  const email = `qa-book-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: PW, email_confirm: true })).data.user!;
  users.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label });
  await admin.from("org_members").insert({ org_id: ORG, user_id: u.id, role });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password: PW }); await elevate(c);
  return { id: u.id, c };
}
const balance = async (uid: string) => ((await admin.from("session_credit_ledger").select("delta").eq("user_id", uid)).data ?? []).reduce((s, r) => s + r.delta, 0);
const allDays = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, [["09:00", "17:00"]]]));
async function mkTherapist(label: string, userId: string | null) {
  const { data, error } = await admin.from("therapists").insert({ org_id: ORG, display_name: `QA ${label} ${tag}`, user_id: userId, active: true, is_mock: true, weekly_hours: allDays, timezone: "America/New_York", session_minutes: 60, buffer_minutes: 0, min_notice_hours: 24, max_days_out: 30 }).select("id").single();
  if (error) throw error;
  therapists.push(data.id);
  return data.id as string;
}

try {
  // ---------- pure math ----------
  check("split 60/40 of $200", JSON.stringify(splitCents(20000, 60)) === JSON.stringify({ payout: 12000, hbt: 8000 }));
  const odd = splitCents(333, 60);
  check("split rounds half-up, remainder to HBT", odd.payout === 200 && odd.hbt === 133, JSON.stringify(odd));
  check("split never loses a cent", [1, 99, 12345, 19999].every((p) => { const s = splitCents(p, 62.5); return s.payout + s.hbt === p; }));
  const sum = summarize([
    { status: "completed", session_price_cents: 20000, therapist_amount_cents: 12000, hbt_amount_cents: 8000, paid_payment_id: null },
    { status: "no_show", session_price_cents: 20000, therapist_amount_cents: 12000, hbt_amount_cents: 8000, paid_payment_id: null },
    { status: "cancelled", session_price_cents: null, therapist_amount_cents: null, hbt_amount_cents: null, paid_payment_id: null },
  ] as never, false);
  check("summary excludes no-shows when unpaid", sum.payout === 12000 && sum.noShows === 1 && sum.cancelled === 1, JSON.stringify(sum));
  const gen = generateSlots({ timezone: "America/New_York", weekly: { "1": [["09:00", "11:00"]] }, sessionMinutes: 60, bufferMinutes: 0, minNoticeHours: 0, maxDaysOut: 400, overrides: [] }, [], new Date("2027-01-04T00:00:00Z"), new Date("2027-01-05T00:00:00Z"));
  check("slot generator respects therapist time zone", gen.join() === "2027-01-04T14:00:00.000Z,2027-01-04T15:00:00.000Z", gen.join());

  // ---------- fixtures ----------
  const A = await mkUser("member-a", "member");
  const B = await mkUser("member-b", "member");
  const T = await mkUser("therapist", "member");
  const ADM = await mkUser("admin", "client_admin");
  const tid = await mkTherapist("one", T.id);
  const tid2 = await mkTherapist("two", null);
  await admin.rpc("grant_session_lot", { _org: ORG, _user: A.id, _qty: 1, _unit_cents: 49900, _source: "manual", _product: null as unknown as string, _dedupe: `qa-grant:${A.id}`, _is_test: true });

  check("therapist without GHL calendar uses simulated provider", providerKind({ ghl_calendar_id: null }) === "simulated");
  const now = new Date();
  const slots = await listSlotsCore(admin, tid, now, new Date(now.getTime() + 10 * 86400e3), deps);
  check("simulated calendar returns slots", slots.length > 10, String(slots.length));
  check("no slot inside 24h notice", slots.every((s) => new Date(s).getTime() >= now.getTime() + 24 * 3600e3));

  // ---------- booking + credits ----------
  const noCred = await bookCore(admin, { orgId: ORG, userId: B.id, therapistId: tid, startsAt: slots[0]!, consume: true, isTest: true }, deps).then(() => "ok", (e) => e.code);
  check("booking without credit rejected", noCred === "NO_CREDITS", noCred);
  const booked = await bookCore(admin, { orgId: ORG, userId: A.id, therapistId: tid, startsAt: slots[0]!, consume: true, isTest: true }, deps);
  check("booking with credit succeeds (simulated)", booked.provider === "simulated");
  check("credit debited", (await balance(A.id)) === 0);
  const after = await listSlotsCore(admin, tid, now, new Date(now.getTime() + 10 * 86400e3), deps);
  check("booked slot no longer offered", !after.includes(slots[0]!));
  const dup = await bookCore(admin, { orgId: ORG, userId: B.id, therapistId: tid, startsAt: slots[0]!, consume: false, isTest: true }, deps).then(() => "ok", (e) => e.code);
  check("same slot cannot be booked twice (app)", dup === "SLOT_UNAVAILABLE", dup);
  const s0 = new Date(slots[0]!);
  const overlap = await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-ov-${tag}`, therapist_id: tid, member_user_id: B.id, starts_at: new Date(s0.getTime() + 30 * 60e3).toISOString(), ends_at: new Date(s0.getTime() + 90 * 60e3).toISOString(), status: "booked", source: "portal", provider: "simulated", is_test: true });
  check("overlapping booking rejected by database", overlap.error?.code === "23P01", overlap.error?.message);

  // reschedule then cancel (>24h out) → refund
  const target = after.find((s) => new Date(s).getTime() > s0.getTime() + 2 * 3600e3)!;
  await rescheduleCore(admin, { sessionId: booked.sessionId, userId: A.id, startsAt: target }, deps);
  const { data: moved } = await admin.from("sessions").select("starts_at").eq("id", booked.sessionId).single();
  check("member reschedules >24h ahead", new Date(moved!.starts_at).toISOString() === target);
  const otherCancel = await cancelCore(admin, { sessionId: booked.sessionId, userId: B.id }, deps).then(() => "ok", (e) => e.code);
  check("member cannot cancel someone else's session", otherCancel === "NOT_FOUND", otherCancel);
  const c1 = await cancelCore(admin, { sessionId: booked.sessionId, userId: A.id }, deps);
  check("cancel >24h refunds credit", c1.refunded && (await balance(A.id)) === 1);
  const c2 = await admin.rpc("cancel_session_tx", { _session: booked.sessionId, _refund: true });
  check("second cancel never double-refunds", c2.data === false && (await balance(A.id)) === 1);

  // inside 24h window
  const soon = new Date(Date.now() + 3 * 3600e3);
  const { data: near } = await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-near-${tag}`, therapist_id: tid2, member_user_id: A.id, starts_at: soon.toISOString(), ends_at: new Date(soon.getTime() + 3600e3).toISOString(), status: "booked", source: "portal", provider: "simulated", is_test: true }).select("id").single();
  const late = await cancelCore(admin, { sessionId: near!.id, userId: A.id }, deps).then(() => "ok", (e) => e.code);
  check("member cannot cancel within 24h", late === "POLICY", late);
  const lateR = await rescheduleCore(admin, { sessionId: near!.id, userId: A.id, startsAt: target }, deps).then(() => "ok", (e) => e.code);
  check("member cannot reschedule within 24h", lateR === "POLICY", lateR);
  const adminLate = await cancelCore(admin, { sessionId: near!.id, asAdmin: true, refund: false }, deps);
  check("admin may cancel within 24h without refund", adminLate.refunded === false);

  check("simulated calendar made zero GHL calls", ghlCalls === 0, String(ghlCalls));
  const { data: rpcDenied } = await A.c.rpc("book_session_tx" as never, { _org: ORG, _user: A.id, _therapist: tid, _type: null, _starts: target, _ends: target, _provider: "simulated", _consume: false } as never);
  check("members cannot call booking transaction directly", rpcDenied === null);

  // ---------- payroll snapshots + locks ----------
  const { data: type } = await admin.from("session_types").select("id, price_cents").eq("org_id", ORG).eq("active", true).order("created_at").limit(1).single();
  const past = new Date("2026-01-06T15:00:00Z");
  const { data: done } = await admin.from("sessions").insert({ org_id: ORG, ghl_appointment_id: `qa-done-${tag}`, therapist_id: tid, member_user_id: A.id, session_type_id: type!.id, starts_at: past.toISOString(), ends_at: new Date(past.getTime() + 3600e3).toISOString(), status: "booked", source: "portal", provider: "simulated", is_test: true }).select("id").single();
  await admin.from("sessions").update({ status: "completed" }).eq("id", done!.id);
  const snap = (await admin.from("sessions").select("session_price_cents, therapist_amount_cents, hbt_amount_cents, completed_at").eq("id", done!.id).single()).data!;
  const exp = splitCents(type!.price_cents, 60);
  check("completion snapshots price and 60/40 split", snap.session_price_cents === type!.price_cents && snap.therapist_amount_cents === exp.payout && snap.hbt_amount_cents === exp.hbt && !!snap.completed_at, JSON.stringify(snap));
  await admin.from("session_types").update({ price_cents: type!.price_cents + 5000 }).eq("id", type!.id);
  await admin.from("sessions").update({ updated_at: new Date().toISOString() }).eq("id", done!.id);
  const snap2 = (await admin.from("sessions").select("session_price_cents").eq("id", done!.id).single()).data!;
  await admin.from("session_types").update({ price_cents: type!.price_cents }).eq("id", type!.id);
  check("price change does not alter completed snapshot", snap2.session_price_cents === type!.price_cents);

  const markArgs = { _therapist: tid, _from: "2026-01-01T00:00:00Z", _to: "2026-01-15T00:00:00Z", _period_start: "2026-01-01", _period_end: "2026-01-14", _paid_on: "2026-01-16", _reference: `qa-${tag}` };
  const memberMark = await A.c.rpc("mark_period_paid", markArgs);
  check("member cannot mark payroll paid", !!memberMark.error);
  const { data: payId, error: payErr } = await ADM.c.rpc("mark_period_paid", markArgs);
  check("admin marks period paid", !payErr && !!payId, payErr?.message);
  const { data: pay } = await admin.from("payroll_payments").select("therapist_amount_cents").eq("id", payId!).single();
  check("payment total equals snapshot payout", pay?.therapist_amount_cents === exp.payout);
  const locked = await admin.from("sessions").update({ status: "no_show" }).eq("id", done!.id);
  check("paid session is locked", !!locked.error && locked.error.message.includes("LOCKED"), locked.error?.message);
  const lockedCancel = await cancelCore(admin, { sessionId: done!.id, asAdmin: true }, deps).then(() => "ok", (e) => e.code);
  check("paid session cannot be cancelled", lockedCancel === "LOCKED", lockedCancel);
  await ADM.c.rpc("reopen_payroll_payment", { _payment: payId! });
  const unlocked = await admin.from("sessions").update({ updated_at: new Date().toISOString() }).eq("id", done!.id);
  check("reopened period unlocks session", !unlocked.error, unlocked.error?.message);

  // ---------- visibility ----------
  const { data: tSees } = await T.c.from("sessions").select("id, therapist_id").in("therapist_id", [tid, tid2]);
  check("therapist sees only own sessions", (tSees ?? []).length > 0 && (tSees ?? []).every((s) => s.therapist_id === tid));
  const { data: bSees } = await B.c.from("sessions").select("id").in("therapist_id", [tid, tid2]);
  check("member without sessions sees none", (bSees ?? []).length === 0);
  const { data: aSees } = await A.c.from("sessions").select("member_user_id").in("therapist_id", [tid, tid2]);
  check("member sees own sessions only", (aSees ?? []).length > 0 && (aSees ?? []).every((s) => s.member_user_id === A.id));
  const { data: tPay } = await T.c.from("payroll_payments").select("id");
  check("therapist cannot read other payroll", (tPay ?? []).every(() => false) || (tPay ?? []).length === 0);
  const tStatus = await T.c.rpc("therapist_set_status", { _session: near!.id, _status: "completed" });
  check("therapist cannot set status on another therapist's session", !!tStatus.error);

  // ---------- offers: join URL privacy ----------
  const { data: prod } = await admin.from("products").insert({ org_id: ORG, slug: `qa-prog-${tag}`, name: `QA Program ${tag}`, session_credits: 0, position: 99 }).select("id").single();
  const { data: ev } = await admin.from("program_events").insert({ org_id: ORG, title: `QA Group ${tag}`, kind: "support_group", join_url: `https://example.com/join/${tag}`, position: 99 }).select("id").single();
  await admin.from("product_events").insert({ org_id: ORG, product_id: prod!.id, event_id: ev!.id });
  await admin.from("member_entitlements").insert({ org_id: ORG, user_id: A.id, product_id: prod!.id, status: "active", source: "manual" });
  const urlsA = (await A.c.rpc("event_join_urls")).data ?? [];
  const urlsB = (await B.c.rpc("event_join_urls")).data ?? [];
  check("entitled member gets join URL", urlsA.some((r: { event_id: string }) => r.event_id === ev!.id));
  check("non-entitled member gets no join URL", !urlsB.some((r: { event_id: string }) => r.event_id === ev!.id));
  const direct = await B.c.from("program_events").select("join_url").eq("id", ev!.id);
  check("join_url not selectable directly", !!direct.error);
  const { data: evList } = await B.c.from("program_events").select("id, title").eq("id", ev!.id);
  check("non-entitled member still sees the event (locked)", (evList ?? []).length === 1);
  const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
  check("signed-out sees no join URLs", ((await anon.rpc("event_join_urls")).data ?? []).length === 0);

  // offer mapping in seed
  const { data: progs } = await admin.from("products").select("slug, includes_all_courses, session_credits, purchase_url, price_text, id").eq("org_id", ORG).in("slug", ["betrayed-program", "couple-program", "unfaithful-program", "therapy-session"]);
  const by = Object.fromEntries((progs ?? []).map((p) => [p.slug, p]));
  check("four offers exist", (progs ?? []).length === 4);
  check("couple program lists its courses explicitly (offer sheet)", by["couple-program"]?.includes_all_courses === false);
  check("therapy session grants 1 credit", by["therapy-session"]?.session_credits === 1);
  check("no made-up purchase links", (progs ?? []).every((p) => !p.purchase_url));
  const { count: couplesEvents } = await admin.from("product_events").select("*", { count: "exact", head: true }).eq("product_id", by["couple-program"]?.id ?? "");
  check("couple program maps groups + intensive", (couplesEvents ?? 0) >= 4, String(couplesEvents));
  const { data: placeholder } = await admin.from("courses").select("id").eq("org_id", ORG).eq("slug", "masterclass-placeholder");
  check("placeholder masterclass removed", (placeholder ?? []).length === 0);

  await admin.from("program_events").delete().eq("id", ev!.id);
  await admin.from("member_entitlements").delete().eq("product_id", prod!.id);
  await admin.from("products").delete().eq("id", prod!.id);
} catch (e) {
  check("script error", false, e instanceof Error ? e.message : String(e));
} finally {
  // cleanup: payments → sessions → ledger → therapists → users
  if (therapists.length) {
    await admin.from("payroll_payments").delete().in("therapist_id", therapists);
    await admin.from("sessions").delete().in("therapist_id", therapists);
    await admin.from("therapists").delete().in("id", therapists);
  }
  if (users.length) {
    await admin.from("sessions").delete().in("member_user_id", users);
    await admin.from("session_credit_ledger").delete().in("user_id", users);
    await admin.from("session_credit_lots").delete().in("user_id", users);
    await admin.from("ghl_outbox").delete().in("user_id", users);
    await admin.from("member_entitlements").delete().in("user_id", users);
    await admin.from("org_members").delete().in("user_id", users);
    await admin.from("profiles").delete().in("id", users);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  }
  const { count: left } = await admin.from("profiles").select("*", { count: "exact", head: true }).like("email", `qa-book-%-${tag}@hbt.example`);
  check("cleanup left no QA users", (left ?? 0) === 0);
  const { data: orgs } = await admin.from("organizations").select("slug");
  check("only HBT org exists", (orgs ?? []).length === 1 && orgs![0]!.slug === "healing-broken-trust");
}

const failed = results.filter((r) => !r[1]);
for (const [n, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `  (${info})` : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
