// Therapist-locked credits: locked booking, legacy credits anywhere, program grants create Brad/Stephanie lots. Self-cleaning, never calls GHL.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { applyProductAccess } from "../src/lib/ghl/service.server";
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!.id as string;
const tag = randomBytes(4).toString("hex");
const email = `qa-tcredits-${tag}@hbt.example`;
const u = (await admin.auth.admin.createUser({ email, password: randomBytes(16).toString("hex") + "Aa1!", email_confirm: true })).data.user!;
await admin.from("profiles").upsert({ id: u.id, email });
await admin.from("org_members").insert({ org_id: org, user_id: u.id, role: "member" });
const mk = async (n: string) => (await admin.from("therapists").insert({ org_id: org, display_name: `QA ${n} ${tag}`, active: true, is_mock: true, session_minutes: 60, session_price_cents: 10000 }).select("id").single()).data!.id as string;
const tA = await mk("A"), tB = await mk("B");
const sessions: string[] = [];
let t0 = Date.now() + 40 * 864e5;
async function book(th: string) {
  const s = new Date(t0); t0 += 3 * 3600e3;
  const { data, error } = await admin.rpc("book_session_tx", { _org: org, _user: u.id, _therapist: th, _type: null as never, _starts: s.toISOString(), _ends: new Date(s.getTime() + 3600e3).toISOString(), _provider: "simulated", _consume: true, _is_test: true });
  if (data) sessions.push(data as string);
  return { id: data as string | null, err: error?.message ?? "" };
}
const lotOf = async (sid: string) => (await admin.from("session_credit_ledger").select("lot_id").eq("dedupe_key", `book:${sid}`).single()).data!.lot_id;
try {
  const { data: lotA } = await admin.rpc("grant_session_lot", { _org: org, _user: u.id, _qty: 1, _unit_cents: 10000, _source: "manual", _product: null as never, _dedupe: `qa-tc:${tag}:a`, _is_test: true, _therapist: tA });
  ok(!!lotA, "therapist-specific lot created");
  const wrong = await book(tB);
  ok(!wrong.id && wrong.err.includes("NO_CREDITS"), "credit for therapist A cannot be booked with B");
  const right = await book(tA);
  ok(!!right.id && (await lotOf(right.id!)) === lotA, "credit for therapist A books with A");
  const { data: legacy } = await admin.rpc("grant_session_lot", { _org: org, _user: u.id, _qty: 2, _unit_cents: 49900, _source: "manual", _product: null as never, _dedupe: `qa-tc:${tag}:legacy`, _is_test: true });
  const lb = await book(tB);
  ok(!!lb.id && (await lotOf(lb.id!)) === legacy, "legacy (any-therapist) credit books with B");
  await admin.rpc("grant_session_lot", { _org: org, _user: u.id, _qty: 1, _unit_cents: 10000, _source: "manual", _product: null as never, _dedupe: `qa-tc:${tag}:a2`, _is_test: true, _therapist: tA });
  const pref = await book(tA);
  const a2 = (await admin.from("session_credit_lots").select("id").eq("dedupe_key", `qa-tc:${tag}:a2`).single()).data!.id;
  ok(!!pref.id && (await lotOf(pref.id!)) === a2, "therapist-locked credit used before legacy credit");
  const s = (await admin.from("sessions").select("session_price_cents").eq("id", pref.id!).single()).data!;
  ok(s.session_price_cents === 10000, "session snapshots the paid unit price");

  const { data: prods } = await admin.from("products").select("id, slug, session_credits, session_credits_therapist_id").in("slug", ["tier-3", "stop-my-divorce-program"]);
  const { data: ths } = await admin.from("therapists").select("id, display_name, session_price_cents").or("display_name.eq.Brad Robinson,display_name.ilike.Stephanie%");
  const brad = ths!.find((t) => t.display_name === "Brad Robinson")!, steph = ths!.find((t) => t.display_name.startsWith("Stephanie"))!;
  for (const p of prods!) await applyProductAccess(admin, { orgId: org, userId: u.id, productId: p.id, productCredits: p.session_credits, action: "grant_access", source: "manual", eventId: `qa-tc:${tag}:${p.slug}` });
  const { data: lots } = await admin.from("session_credit_lots").select("quantity, therapist_id, unit_price_cents, product_id").eq("user_id", u.id).not("product_id", "is", null);
  const t3 = prods!.find((p) => p.slug === "tier-3")!, smd = prods!.find((p) => p.slug === "stop-my-divorce-program")!;
  ok(lots!.some((l) => l.product_id === t3.id && l.quantity === 10 && l.therapist_id === brad.id && l.unit_price_cents === brad.session_price_cents), "Tier 3 grants 10 Brad credits at Brad's price");
  ok(lots!.some((l) => l.product_id === smd.id && l.quantity === 1 && l.therapist_id === steph.id && l.unit_price_cents === steph.session_price_cents), "Stop My Divorce Bundle grants 1 Stephanie credit");
  ok(!lots!.some((l) => l.therapist_id === null && l.product_id === t3.id), "no any-therapist credits from Tier 3");
} finally {
  if (sessions.length) { await admin.from("session_credit_ledger").delete().in("session_id", sessions); await admin.from("session_status_log").delete().in("session_id", sessions); await admin.from("sessions").delete().in("id", sessions); }
  for (const t of ["session_credit_ledger", "session_credit_lots", "ghl_outbox", "member_entitlements", "org_members"]) await admin.from(t).delete().eq("user_id", u.id);
  await admin.from("therapists").delete().in("id", [tA, tB]);
  await admin.from("profiles").delete().eq("id", u.id);
  await admin.auth.admin.deleteUser(u.id);
  const left = (await admin.from("session_credit_lots").select("id", { count: "exact", head: true }).eq("user_id", u.id)).count;
  ok(left === 0, "cleanup removed all fixtures");
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
