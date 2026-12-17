// Auto-created GHL calendars per session type, against a MOCKED GHL fetch (never the real API). Self-cleaning.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { createGhlClient } from "../src/lib/ghl/client.server";
import { syncTypeCalendar, CalendarSetupError } from "../src/lib/ghl/calendars.server";
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!.id as string;
const tag = randomBytes(4).toString("hex");
const calls: { method: string; url: string; body: any }[] = [];
let deny = false;
const mockFetch = (async (url: string, init: RequestInit) => {
  const body = init.body ? JSON.parse(String(init.body)) : null;
  calls.push({ method: String(init.method), url: String(url), body });
  if (!String(url).startsWith("https://services.leadconnectorhq.com/")) throw new Error("unexpected host");
  if (deny) return new Response(JSON.stringify({ message: "The token is not authorized for this scope." }), { status: 401 });
  if (init.method === "GET") return new Response(JSON.stringify({ calendar: { id: "std-cal", openHours: [{ daysOfTheWeek: [1], hours: [{ openHour: 9, openMinute: 0, closeHour: 17, closeMinute: 0 }] }], slotBuffer: 15, slotBufferUnit: "mins", notifications: [{ type: "email" }], locationConfigurations: [{ kind: "zoom_conference" }], teamMembers: [{ userId: "ghl-user-1", meetingLocation: "https://zoom.example/x" }], slotDuration: 90 } }));
  if (init.method === "POST") return new Response(JSON.stringify({ calendar: { id: `new-cal-${tag}` } }));
  return new Response(JSON.stringify({ calendar: { id: "x" } }));
}) as unknown as typeof fetch;
const ghl = createGhlClient({ token: "qa-fake", locationId: "loc-qa", fetch: mockFetch });
const th = (await admin.from("therapists").insert({ org_id: org, display_name: `QA Cal ${tag}`, active: true, is_mock: true, session_minutes: 90, session_price_cents: 47000 }).select("id").single()).data!.id as string;
try {
  const ty = (await admin.from("therapist_session_types").insert({ org_id: org, therapist_id: th, name: "Betrayed Trauma Session", slug: "bts", minutes: 180, price_cents: 94000, sold_separately: false }).select("id").single()).data!.id as string;
  let msg = ""; try { await syncTypeCalendar(admin, ghl, ty); } catch (e) { msg = (e as Error).message; }
  ok(msg.includes("isn't linked to a GoHighLevel user") && calls.length === 0, "no GHL user: clear error, nothing created");
  ok(!!(await admin.from("therapist_session_types").select("ghl_calendar_error").eq("id", ty).single()).data!.ghl_calendar_error, "error shown on the session type");
  await admin.from("therapists").update({ ghl_user_id: `ghl-user-1-${tag}`, ghl_calendar_id: "std-cal" }).eq("id", th);
  deny = true; msg = ""; try { await syncTypeCalendar(admin, ghl, ty); } catch (e) { msg = (e as Error).message; }
  ok(msg.includes("calendars.write"), "token without calendars.write: says exactly what's missing");
  deny = false; calls.length = 0;
  const r = await syncTypeCalendar(admin, ghl, ty);
  const post = calls.find((c) => c.method === "POST")!;
  ok(r.action === "created" && calls[0]!.method === "GET" && calls[0]!.url.endsWith("/calendars/std-cal"), "reads the therapist's Standard calendar first");
  ok(post.body.name === `QA Cal ${tag} – Betrayed Trauma Session (180 min)` && post.body.slotDuration === 180 && post.body.slotInterval === 30, "name, 180-min duration, 30-min interval");
  ok(post.body.teamMembers.length === 1 && post.body.teamMembers[0].userId === `ghl-user-1-${tag}` && post.body.calendarType === "round_robin", "assigned only to the therapist's GHL user");
  ok(post.body.slotBuffer === 15 && post.body.openHours?.length === 1 && post.body.notifications?.length === 1 && post.body.locationConfigurations?.length === 1, "copies hours, buffers, location and notifications");
  const row = (await admin.from("therapist_session_types").select("ghl_calendar_id, ghl_calendar_auto, ghl_calendar_error").eq("id", ty).single()).data!;
  ok(row.ghl_calendar_id === `new-cal-${tag}` && row.ghl_calendar_auto && !row.ghl_calendar_error, "calendar id stored on the type");
  calls.length = 0;
  await admin.from("therapist_session_types").update({ minutes: 150 }).eq("id", ty);
  await syncTypeCalendar(admin, ghl, ty);
  ok(calls.length === 1 && calls[0]!.method === "PUT" && calls[0]!.body.slotDuration === 150, "changing minutes updates the GHL duration");
  calls.length = 0;
  await admin.from("therapist_session_types").update({ active: false }).eq("id", ty);
  const d = await syncTypeCalendar(admin, ghl, ty);
  ok(d.action === "disabled" && calls[0]!.method === "PUT" && calls[0]!.body.isActive === false && !calls.some((c) => c.method === "DELETE"), "deactivating disables (never deletes)");
  const team = (await admin.from("therapist_session_types").insert({ org_id: org, therapist_id: th, name: "Intensive", slug: "int", minutes: 360, booking_mode: "team_scheduled", sold_separately: false }).select("id").single()).data!.id as string;
  calls.length = 0; await syncTypeCalendar(admin, ghl, team);
  ok(calls.length === 0, "team-scheduled types never create a calendar");
  ok(!(CalendarSetupError.prototype instanceof TypeError), "error type is admin-facing");
} finally {
  await admin.from("therapist_session_types").delete().eq("therapist_id", th);
  await admin.from("therapists").delete().eq("id", th);
  ok(((await admin.from("therapists").select("id").eq("id", th)).data ?? []).length === 0, "cleanup removed fixtures");
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
