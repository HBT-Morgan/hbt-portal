/** Workshop QA. HBT-only disposable users; never calls GHL. Run: bun scripts/qa-workshop.ts */
import { elevate } from "./qa-mfa";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const tag = randomBytes(4).toString("hex"), pw = randomBytes(16).toString("hex") + "A!", users: string[] = [];
const results: [string, boolean, string?][] = []; const check = (name: string, ok: boolean, info?: string) => results.push([name, ok, info]);
async function user(label: string, role: "member" | "client_admin", org: string) { const email = `qa-workshop-${label}-${tag}@hbt.example`; const u = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true })).data.user!; users.push(u.id); await admin.from("profiles").upsert({ id: u.id, email, first_name: label }); await admin.from("org_members").insert({ org_id: org, user_id: u.id, role }); const c = createClient(URL_, ANON, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email, password: pw }); await elevate(c); return { id: u.id, c }; }
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
let eventId = "";
try {
  const event = (await admin.from("program_events").select("id,title").eq("org_id", org.id).eq("title", "Live Couples Workshop").single()).data!; eventId = event.id;
  const dates = (await admin.from("event_dates").select("id,starts_on,ends_on,status").eq("event_id", event.id).order("starts_on")).data ?? [];
  check("workshop renamed", event.title === "Live Couples Workshop");
  check("two approved 2026 weekends seeded", dates.some((d) => d.starts_on === "2026-10-09" && d.ends_on === "2026-10-11") && dates.some((d) => d.starts_on === "2026-11-20" && d.ends_on === "2026-11-22"));
  const member = await user("member", "member", org.id), locked = await user("locked", "member", org.id), adm = await user("admin", "client_admin", org.id);
  const couple = (await admin.from("products").select("id").eq("org_id", org.id).eq("slug", "couple-program").single()).data!;
  await admin.from("member_entitlements").insert({ org_id: org.id, user_id: member.id, product_id: couple.id, status: "active", source: "manual" });
  const today = new Date().toISOString().slice(0, 10);
  const open = dates.find((d) => d.status === "open" && d.starts_on >= today)!;
  const denied = await locked.c.rpc("request_workshop_date", { _event: event.id, _date: open.id, _attendance: "virtual" });
  check("locked member cannot request weekend", !!denied.error);
  const requested = await member.c.rpc("request_workshop_date", { _event: event.id, _date: open.id, _attendance: "virtual" });
  check("entitled member can request weekend", !requested.error && !!requested.data, requested.error?.message);
  const own = (await member.c.from("event_registrations").select("status,event_date_id").eq("event_id", event.id)).data ?? [];
  check("preference remains requested", own.length === 1 && own[0]!.status === "requested" && own[0]!.event_date_id === open.id);
  const hidden = (await locked.c.from("event_registrations").select("id").eq("event_id", event.id)).data ?? [];
  check("other member cannot read preference", hidden.length === 0);
  const outbox = (await admin.from("ghl_outbox").select("id,event").eq("user_id", member.id).eq("event", "workshop_date_requested")).data ?? [];
  check("request queues GHL event without sending", outbox.length === 1);
  await member.c.rpc("request_workshop_date", { _event: event.id, _date: open.id, _attendance: "virtual" });
  const deduped = (await admin.from("ghl_outbox").select("id").eq("user_id", member.id).eq("event", "workshop_date_requested")).data ?? [];
  check("same request is deduplicated", deduped.length === 1);
  const reg = (await admin.from("event_registrations").select("id").eq("event_id", event.id).eq("user_id", member.id).single()).data!;
  const confirm = await adm.c.from("event_registrations").update({ status: "confirmed", confirmed_at: new Date().toISOString() }).eq("id", reg.id);
  check("admin can confirm registration", !confirm.error);
  const memberConfirm = await member.c.from("event_registrations").update({ status: "confirmed" }).eq("id", reg.id).select();
  check("member cannot self-confirm", !!memberConfirm.error || !memberConfirm.data?.length);
  const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
  check("signed-out cannot read workshop dates", ((await anon.from("event_dates").select("id").eq("event_id", event.id)).data ?? []).length === 0);
} catch (error) { check("script error", false, error instanceof Error ? error.message : String(error)); }
finally { if (users.length) { await admin.from("event_registrations").delete().eq("event_id", eventId).in("user_id", users); await admin.from("ghl_outbox").delete().in("user_id", users); await admin.from("member_entitlements").delete().in("user_id", users); await admin.from("org_members").delete().in("user_id", users); await admin.from("profiles").delete().in("id", users); for (const id of users) await admin.auth.admin.deleteUser(id); } const left = await admin.from("profiles").select("id", { count: "exact", head: true }).like("email", `qa-workshop-%-${tag}@hbt.example`); check("cleanup left no workshop fixtures", (left.count ?? 0) === 0); }
for (const [name, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && info ? `  (${info})` : ""}`); const failures = results.filter((r) => !r[1]); console.log(`\n${results.length - failures.length}/${results.length} passed`); process.exit(failures.length ? 1 : 0);