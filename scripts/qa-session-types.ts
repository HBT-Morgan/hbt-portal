// Per-therapist session types: type-locked booking, legacy lots only for Standard, team-scheduled task with 2 appointments
// on different days against one lot, typed program grants, payroll split. Self-cleaning; mock therapists never call GHL.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { applyProductAccess } from "../src/lib/ghl/service.server";
import { scheduleTaskCore } from "../src/lib/scheduling/booking.server";
import { splitPrice, typedSessionsLabel, typedSessionLine } from "../src/lib/session-types";
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!.id as string;
const tag = randomBytes(4).toString("hex");
const email = `qa-stypes-${tag}@hbt.example`;
const u = (await admin.auth.admin.createUser({ email, password: randomBytes(16).toString("hex") + "Aa1!", email_confirm: true })).data.user!;
await admin.from("profiles").upsert({ id: u.id, email });
await admin.from("org_members").insert({ org_id: org, user_id: u.id, role: "member" });
const th = (await admin.from("therapists").insert({ org_id: org, display_name: `QA Types ${tag}`, active: true, is_mock: true, session_minutes: 90, session_price_cents: 47000 }).select("id").single()).data!.id as string;
const sessions: string[] = [];
let t0 = Date.now() + 45 * 864e5;
async function book(typeId: string | null) {
  const s = new Date(t0); t0 += 4 * 3600e3;
  const { data, error } = await admin.rpc("book_session_tx", { _org: org, _user: u.id, _therapist: th, _type: null as never, _starts: s.toISOString(), _ends: new Date(s.getTime() + 3600e3).toISOString(), _provider: "simulated", _consume: true, _is_test: true, _ttype: typeId as never });
  if (data) sessions.push(data as string);
  return { id: data as string | null, err: error?.message ?? "" };
}
const lot = async (qty: number, unit: number, key: string, type: string | null, therapist: string | null = null) =>
  (await admin.rpc("grant_session_lot", { _org: org, _user: u.id, _qty: qty, _unit_cents: unit, _source: "manual", _product: null as never, _dedupe: `qa-st:${tag}:${key}`, _is_test: true, _therapist: therapist as never, _session_type: type as never })).data as string;
const lotOf = async (sid: string) => (await admin.from("session_credit_ledger").select("lot_id").eq("dedupe_key", `book:${sid}`).single()).data!.lot_id;
try {
  ok(typedSessionsLabel(1, "Betrayed Trauma Session", "Brad Robinson", 180) === "1 Betrayed Trauma Session with Brad (3 hours)", "label: 1 Betrayed Trauma Session with Brad (3 hours)");
  ok(typedSessionsLabel(2, "Standard session", "Brad Robinson", 90) === "2 Standard sessions with Brad (90 min each)", "label: 2 Standard sessions with Brad (90 min each)");
  ok(typedSessionLine(5, "Standard session", "Brad Robinson", 90) === "5 x Standard session with Brad Robinson (90 min)", "Stripe line names type, therapist and minutes");
  ok(JSON.stringify(splitPrice(250000, 4)) === "[62500,62500,62500,62500]" && JSON.stringify(splitPrice(1001, 2)) === "[501,500]", "price split evenly, remainder on first");

  const std = (await admin.from("therapist_session_types").select("id, minutes, price_cents").eq("therapist_id", th).eq("is_standard", true).single()).data!;
  ok(std.minutes === 90 && std.price_cents === 47000, "new therapist gets a Standard type from their rate");
  const deep = (await admin.from("therapist_session_types").insert({ org_id: org, therapist_id: th, name: "QA Deep", slug: "qa-deep", minutes: 180, price_cents: 94000, sold_separately: false }).select("id").single()).data!.id as string;
  const team = (await admin.from("therapist_session_types").insert({ org_id: org, therapist_id: th, name: "QA Intensive", slug: "qa-intensive", minutes: 360, price_cents: 250001, booking_mode: "team_scheduled", sold_separately: false }).select("id").single()).data!.id as string;

  const dLot = await lot(1, 94000, "deep", deep);
  const wrong = await book(std.id);
  ok(!wrong.id && wrong.err.includes("NO_CREDITS"), "a QA Deep session can't be booked as a Standard session");
  const right = await book(deep);
  ok(!!right.id && (await lotOf(right.id!)) === dLot, "a QA Deep session books only as QA Deep");

  const legacy = await lot(1, 49900, "legacy", null);
  const lDeep = await book(deep);
  ok(!lDeep.id && lDeep.err.includes("NO_CREDITS"), "older any-therapist session can't book a non-standard type");
  const lStd = await book(std.id);
  ok(!!lStd.id && (await lotOf(lStd.id!)) === legacy, "older any-therapist session books a Standard session");

  const tLot = await lot(1, 250001, "team", team);
  const task = (await admin.from("session_schedule_tasks").select("*").eq("lot_id", tLot).single()).data;
  ok(!!task && task.sessions_owed === 1 && task.reason === "team_scheduled", "team-scheduled purchase creates a To schedule task (1 owed)");
  const tm = await book(team);
  ok(!tm.id, "team-scheduled type can't be self-booked");
  const d1 = new Date(Date.now() + 50 * 864e5), d2 = new Date(d1.getTime() + 864e5);
  const r = await scheduleTaskCore(admin as never, { taskId: task!.id, appointments: [{ startsAt: d1.toISOString(), endsAt: new Date(d1.getTime() + 180 * 60e3).toISOString() }, { startsAt: d2.toISOString(), endsAt: new Date(d2.getTime() + 180 * 60e3).toISOString() }] });
  sessions.push(...r.sessionIds);
  const appts = (await admin.from("sessions").select("id, session_price_cents, starts_at, therapist_session_type_id").in("id", r.sessionIds).order("starts_at")).data!;
  ok(appts.length === 2 && new Date(appts[0]!.starts_at).toDateString() !== new Date(appts[1]!.starts_at).toDateString(), "admin booked 2 appointments on different days for one owed session");
  ok(appts[0]!.session_price_cents === 125001 && appts[1]!.session_price_cents === 125000, "paid price split evenly across the appointments");
  const used = (await admin.from("session_credit_ledger").select("delta").eq("lot_id", tLot)).data!.reduce((a, x) => a + x.delta, 0);
  ok(used === 0, "one lot session used for both appointments");
  const after = (await admin.from("session_schedule_tasks").select("status, sessions_owed").eq("id", task!.id).single()).data!;
  ok(after.status === "done" && after.sessions_owed === 0, "task closes when nothing is owed");
  let again = false; try { await scheduleTaskCore(admin as never, { taskId: task!.id, appointments: [{ startsAt: d2.toISOString(), endsAt: new Date(d2.getTime() + 60e3 * 60).toISOString() }] }); again = true; } catch { /* expected */ }
  ok(!again, "can't schedule more than was bought");
  for (const a of appts) await admin.from("sessions").update({ status: "completed" }).eq("id", a.id);
  const paid = (await admin.from("sessions").select("therapist_amount_cents, session_price_cents").in("id", r.sessionIds)).data!;
  ok(paid.every((p) => p.therapist_amount_cents === Math.round(p.session_price_cents! * 0.6)), "payroll pays 60% of each appointment's share");

  const { data: prods } = await admin.from("products").select("id, slug, session_credits").in("slug", ["betrayed-program", "tier-3", "stop-my-divorce-program"]);
  for (const p of prods!) await applyProductAccess(admin, { orgId: org, userId: u.id, productId: p.id, productCredits: p.session_credits, action: "grant_access", source: "manual", eventId: `qa-st:${tag}:${p.slug}` });
  const { data: lots } = await admin.from("session_credit_lots").select("id, quantity, unit_price_cents, product_id, therapist_session_types(slug, therapists(display_name))").eq("user_id", u.id).not("product_id", "is", null);
  const has = (slug: string, type: string, who: string, q: number) => lots!.some((l: any) => l.product_id === prods!.find((p) => p.slug === slug)!.id && l.quantity === q && l.therapist_session_types?.slug === type && l.therapist_session_types?.therapists?.display_name.startsWith(who));
  ok(has("betrayed-program", "betrayed-trauma-session", "Brad", 1), "Betrayed Bundle grants 1 Brad Betrayed Trauma Session");
  ok(has("tier-3", "standard", "Brad", 10) && has("tier-3", "intensive", "Brad", 1), "Tier 3 grants 10 Brad Standard sessions + 1 Brad Intensive");
  ok(has("stop-my-divorce-program", "standard", "Stephanie", 1), "Stop My Divorce Bundle grants 1 Stephanie Standard session");
  const ik = await admin.from("session_schedule_tasks").select("id").eq("user_id", u.id).eq("status", "open");
  ok((ik.data ?? []).length >= 1, "program Intensive lands in To schedule");
} finally {
  if (sessions.length) { await admin.from("session_credit_ledger").delete().in("session_id", sessions); await admin.from("session_status_log").delete().in("session_id", sessions); await admin.from("sessions").delete().in("id", sessions); }
  for (const t of ["session_credit_ledger", "session_schedule_tasks", "session_credit_lots", "ghl_outbox", "member_entitlements", "org_members"]) await admin.from(t).delete().eq("user_id", u.id);
  await admin.from("therapists").delete().eq("id", th);
  await admin.from("profiles").delete().eq("id", u.id);
  await admin.auth.admin.deleteUser(u.id);
  const left = (await admin.from("session_credit_lots").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count;
  const types = (await admin.from("therapist_session_types").select("id", { count: "exact", head: true }).eq("therapist_id", th)).count;
  ok(left === 0 && types === 0, "cleanup removed all fixtures");
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
