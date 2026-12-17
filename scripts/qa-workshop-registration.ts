/** Relative-date endpoint/booking QA; fixtures stay for browser checks until cleanup. No GHL calls. */
import { supabaseAdmin as admin } from "../src/integrations/supabase/client.server";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { effectiveRegistrationClose, workshopToday } from "../src/lib/workshops";

const file = "/tmp/browser/workshop-registration/fixture.json";
async function cleanup(id: string) {
  const dates = await admin.from("event_dates").delete().eq("event_id", id);
  if (dates.error) throw dates.error;
  const event = await admin.from("program_events").delete().eq("id", id);
  if (event.error) throw event.error;
}
const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); console.log(`PASS ${message}`); };

if (process.argv[2] === "cleanup") {
  await cleanup(JSON.parse(readFileSync(file, "utf8")).id);
  console.log("Registration fixtures removed");
} else {
  const { data: org, error } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
  if (!org || error) throw error ?? Error("HBT missing");
  const slug = `qa-registration-${crypto.randomUUID().slice(0, 8)}`;
  const ev = await admin.from("program_events").insert({ org_id: org.id, title: "QA registration windows", slug, kind: "workshop", formats: "both", published: true }).select("id").single();
  if (!ev.data || ev.error) throw ev.error ?? Error("Workshop fixture failed");
  const id = ev.data.id, today = workshopToday();
  const day = (n: number) => {
    const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
  };
  try {
    const inserts = await admin.from("event_dates").insert([-1, 0, 1, 2, 3, 4, 5].map(n => ({
      org_id: org.id, event_id: id, starts_on: day(n), ends_on: day(n + 2), days: 3, timezone: "America/Chicago",
      status: n === 5 ? "cancelled" : "open", registration_closes_on: n === 4 ? day(-1) : null,
    }))).select("id, starts_on");
    if (inserts.error) throw inserts.error;
    const dateId = (n: number) => { const d = inserts.data?.find(d => d.starts_on === day(n)); if (!d) throw Error("Missing fixture date"); return d.id; };
    async function endpoint() {
      const response = await fetch(`http://localhost:8080/api/public/workshops/${slug}`, { headers: { Origin: "https://heal.healingbrokentrust.com" } });
      check(response.status === 200, "endpoint returns successful public data");
      return response.json();
    }
    const data = await endpoint();
    check(JSON.stringify(data.dates.map((d: { starts_on: string }) => d.starts_on)) === JSON.stringify([1,2,3,4].map(day)), "started yesterday/today and cancelled dates excluded");
    check(data.dates[0].registration_open === false, "tomorrow remains visible but closed");
    check(data.dates[1].registration_open === true && data.dates[2].registration_open === true, "two-plus days ahead remain open");
    check(data.dates[3].registration_open === false, "earlier explicit close overrides default");
    check(!/price|attendee|user_id|org_id|join_url/.test(JSON.stringify(data)), "endpoint contains no private fields");
    for (const n of [-1,0,1,2,3,4,5]) {
      const r = await admin.rpc("workshop_date_bookable", { _date: dateId(n), _attendance: "virtual" });
      if (r.error) throw r.error;
      check(r.data === (n === 2 || n === 3), `booking cutoff matches website for offset ${n}`);
    }
    const override = await admin.from("event_dates").update({ registration_closes_on: today }).eq("id", dateId(1));
    if (override.error) throw override.error;
    check((await endpoint()).dates[0].registration_open === true, "explicit override opens tomorrow until tonight");
    const overridden = await admin.rpc("workshop_date_bookable", { _date: dateId(1), _attendance: "virtual" });
    check(overridden.data === true, "booking respects explicit last registration day");
    const restore = await admin.from("event_dates").update({ registration_closes_on: null }).eq("id", dateId(1));
    if (restore.error) throw restore.error;
    for (const [instant, expected] of [["2026-12-10T05:59:59Z", true], ["2026-12-10T06:00:00Z", false]] as const) {
      const r = await admin.rpc("workshop_registration_open", { _starts: "2026-12-11", _opens: null as never, _closes: null as never, _timezone: "America/Chicago", _at: instant });
      if (r.error) throw r.error;
      check(r.data === expected, `database respects Chicago midnight at ${instant}`);
    }
    mkdirSync("/tmp/browser/workshop-registration", { recursive: true });
    writeFileSync(file, JSON.stringify({ id, slug, today, days: [1,2,3,4].map(day), dates: inserts.data, close: effectiveRegistrationClose({ starts_on: day(2) }) }));
  } catch (e) { await cleanup(id); throw e; }
}