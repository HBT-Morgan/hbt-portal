/** Workshops QA: two dates, disposable member, seat/format/window rules, move, cancel (never delete), cleanup. No email, no GHL. */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
const url = process.env["SUPABASE_URL"], key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !key) throw new Error("QA access unavailable");
const admin = createClient(url, key, { auth: { persistSession: false } });
const tag = randomBytes(4).toString("hex");
const checks: [string, boolean][] = [];
const check = (n: string, ok: boolean) => { checks.push([n, ok]); console.log(`${ok ? "PASS" : "FAIL"} ${n}`); };
const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
if (!org) throw new Error("HBT missing");
const before = await admin.from("event_dates").select("id, starts_on, days, start_time, end_time, status").eq("org_id", org.id).order("starts_on");
let eventId: string | null = null, userId: string | null = null, user2: string | null = null;
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
try {
  const ev = await admin.from("program_events").insert({ org_id: org.id, kind: "workshop", title: `QA Workshop ${tag}`, slug: `qa-workshop-${tag}`, formats: "both", capacity_in_person: 1, published: true, default_days: 2 }).select("id").single();
  if (ev.error) throw ev.error; eventId = ev.data.id;
  const dup = await admin.from("program_events").insert({ org_id: org.id, kind: "workshop", title: "dup", slug: `qa-workshop-${tag}` });
  check("workshop identifiers are unique", !!dup.error);
  const a = (await admin.from("event_dates").insert({ org_id: org.id, event_id: eventId, starts_on: day(30), ends_on: day(31), days: 2 }).select("id").single()).data!;
  const b = (await admin.from("event_dates").insert({ org_id: org.id, event_id: eventId, starts_on: day(60), ends_on: day(61), days: 2, virtual_available: false }).select("id").single()).data!;
  const mk = async (l: string) => { const u = (await admin.auth.admin.createUser({ email: `qa-ws-${l}-${tag}@hbt.example`, password: randomBytes(16).toString("hex") + "Aa1!", email_confirm: true })).data.user!; await admin.from("profiles").upsert({ id: u.id, email: u.email, first_name: "QA" }); await admin.from("org_members").insert({ org_id: org.id, user_id: u.id, role: "member" }); return u.id; };
  userId = await mk("a"); user2 = await mk("b");
  const ok = async (date: string, att: string, u: string | null = null) => (await admin.rpc("workshop_date_bookable", { _date: date, _attendance: att, _user: u as never })).data === true;
  check("open date is bookable in person", await ok(a.id, "in_person"));
  check("date without virtual refuses virtual", !(await ok(b.id, "virtual")));
  const reg = await admin.from("event_registrations").insert({ org_id: org.id, event_id: eventId, user_id: userId, event_date_id: a.id, attendance: "in_person", status: "confirmed", source: "admin" }).select("id").single();
  check("disposable member registered", !reg.error);
  check("in-person seat cap (1) reached for others", !(await ok(a.id, "in_person", user2)));
  check("own seat does not block the same member", await ok(a.id, "in_person", userId));
  check("virtual has no cap", await ok(a.id, "virtual", user2));
  await admin.from("event_dates").update({ capacity_in_person: 2 }).eq("id", a.id);
  check("per-date seat override wins", await ok(a.id, "in_person", user2));
  await admin.from("event_dates").update({ sold_out: true }).eq("id", a.id);
  check("sold-out flag closes the date", !(await ok(a.id, "virtual", user2)));
  await admin.from("event_dates").update({ sold_out: false, registration_opens_on: day(5) }).eq("id", a.id);
  check("registration not yet open", !(await ok(a.id, "virtual", user2)));
  await admin.from("event_dates").update({ registration_opens_on: null, registration_closes_on: day(-1) }).eq("id", a.id);
  check("registration closed", !(await ok(a.id, "virtual", user2)));
  await admin.from("event_registrations").update({ event_date_id: b.id }).eq("id", reg.data!.id);
  check("member moved to second date", (await admin.from("event_registrations").select("event_date_id").eq("id", reg.data!.id).single()).data?.event_date_id === b.id);
  const del = await admin.from("event_dates").delete().eq("id", b.id);
  check("date with registrations cannot be deleted", !!del.error && !!(await admin.from("event_dates").select("id").eq("id", b.id).maybeSingle()).data);
  await admin.from("event_dates").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", b.id);
  await admin.from("event_registrations").update({ needs_follow_up: true, follow_up_note: "Date cancelled, choose a new date" }).eq("event_date_id", b.id);
  const r2 = (await admin.from("event_registrations").select("needs_follow_up, event_date_id").eq("id", reg.data!.id).single()).data;
  check("cancelled date keeps registration, flagged for follow-up", r2?.needs_follow_up === true && r2.event_date_id === b.id);
  check("cancelled date not bookable", !(await ok(b.id, "in_person", user2)));
  const bad = await admin.from("event_registrations").update({ attended: "maybe" }).eq("id", reg.data!.id);
  check("attendance only attended or no-show", !!bad.error);
  check("empty date can be deleted", !(await admin.from("event_dates").delete().eq("id", a.id)).error);
} finally {
  if (eventId) { await admin.from("event_registrations").delete().eq("event_id", eventId); await admin.from("event_dates").delete().eq("event_id", eventId); await admin.from("program_events").delete().eq("id", eventId); }
  for (const id of [userId, user2].filter(Boolean) as string[]) { await admin.from("ghl_outbox").delete().eq("user_id", id); await admin.from("org_members").delete().eq("user_id", id); await admin.from("profiles").delete().eq("id", id); await admin.auth.admin.deleteUser(id); }
}
const after = await admin.from("event_dates").select("id, starts_on, days, start_time, end_time, status").eq("org_id", org.id).order("starts_on");
check("existing dates (incl. Nov 20, 3 days) untouched", JSON.stringify(before.data) === JSON.stringify(after.data) && !!after.data?.some((d) => d.starts_on === "2026-11-20" && d.days === 3));
check("fixtures removed", !(await admin.from("program_events").select("id").like("slug", `qa-workshop-${tag}%`)).data?.length);
const failed = checks.filter(([, o]) => !o).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
