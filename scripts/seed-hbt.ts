// Seeds the Healing Broken Trust tenant (idempotent). Run: bun scripts/seed-hbt.ts (needs service-role env).
import { createClient } from "@supabase/supabase-js";
import episodes from "./hbt-episodes.json";
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
// HBT test accounts get a random password each run (never a shared one). Sign in via your own admin account instead.
const PW = crypto.randomUUID() + "Aa1!";
const must = <T>(r: { data: T; error: { message: string } | null }, what: string) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const org = must(await admin.from("organizations").upsert({
  slug: "healing-broken-trust", name: "Healing Broken Trust", portal_name: "Healing Broken Trust Portal",
  background_color: "#f7f4ee", accent_color: "#c26b3f", surface_color: "#232742",
  font_family: "Public Sans", heading_font_family: "Newsreader",
  logo_url: "https://images.squarespace-cdn.com/content/v1/60691accd867c646bbb350d5/07fa6d7d-a5d2-45b0-8289-9d4deaecf7bf/HBT+-+option+3.png?format=1500w",
}, { onConflict: "slug" }).select().single(), "org")!;

must(await admin.from("org_modules").upsert(["courses", "downloads", "podcast", "sessions"].map((module) => ({ org_id: org.id, module, enabled: true })), { onConflict: "org_id,module" }), "modules");
await admin.from("org_integrations").upsert({ org_id: org.id }, { onConflict: "org_id", ignoreDuplicates: true });

// ---- Offer structure (no purchase links yet: locked cards fall back to "Book a discovery call") ----
// Remove the old placeholder masterclass + product.
await admin.from("products").delete().eq("org_id", org.id).eq("slug", "masterclass");
await admin.from("courses").delete().eq("org_id", org.id).eq("slug", "masterclass-placeholder");

const courses = must(await admin.from("courses").upsert([
  { org_id: org.id, slug: "betrayed-masterclass", title: "Betrayed Masterclass", description: "For the betrayed partner: understand what happened and begin to heal.", status: "published", show_when_locked: true, position: 0 },
  { org_id: org.id, slug: "unfaithful-masterclass", title: "Unfaithful Masterclass", description: "For the unfaithful partner: take responsibility and rebuild trust.", status: "published", show_when_locked: true, position: 1 },
], { onConflict: "org_id,slug" }).select(), "courses")!;
const courseId = (slug: string) => courses.find((c) => c.slug === slug)!.id;

const products = must(await admin.from("products").upsert([
  { org_id: org.id, slug: "betrayed-program", name: "Betrayed Program", price_text: "$2,497", purchase_url: null, position: 0, includes_all_courses: false, session_credits: 0,
    description: "Individual (Betrayed) Support Group, Betrayed 3 Hour Workshop (live, online only) and the Betrayed Masterclass." },
  { org_id: org.id, slug: "couple-program", name: "Couple Program", price_text: "$4,997", purchase_url: null, position: 1, includes_all_courses: true, session_credits: 0,
    description: "Couples and Individual Support Groups, Live Couples Workshop (in person or virtual), and all MasterClasses." },
  { org_id: org.id, slug: "unfaithful-program", name: "Unfaithful Program", price_text: "$2,497", purchase_url: null, position: 2, includes_all_courses: false, session_credits: 0,
    description: "Individual (Unfaithful) Support Group, Unfaithful 3 Hour Workshop (live, online only) and the Unfaithful Masterclass." },
  { org_id: org.id, slug: "therapy-session", name: "1-on-1 Therapy Session", price_text: null, purchase_url: null, position: 3, includes_all_courses: false, session_credits: 1,
    description: "A private session with one of our therapists." },
], { onConflict: "org_id,slug" }).select(), "products")!;
const productId = (slug: string) => products.find((p) => p.slug === slug)!.id;
for (const p of products) await admin.from("product_courses").delete().eq("product_id", p.id);
must(await admin.from("product_courses").insert([
  { product_id: productId("betrayed-program"), course_id: courseId("betrayed-masterclass"), org_id: org.id },
  { product_id: productId("unfaithful-program"), course_id: courseId("unfaithful-masterclass"), org_id: org.id },
]), "product courses");

const EVENTS = [
  { title: "Betrayed Support Group", kind: "support_group", format: "Live · Online", description: "A guided group for betrayed partners.", programs: ["betrayed-program", "couple-program"] },
  { title: "Unfaithful Support Group", kind: "support_group", format: "Live · Online", description: "A guided group for unfaithful partners.", programs: ["unfaithful-program", "couple-program"] },
  { title: "Couples Support Group", kind: "support_group", format: "Live · Online", description: "A guided group for couples rebuilding together.", programs: ["couple-program"] },
  { title: "Betrayed 3 Hour Workshop", kind: "workshop", format: "Live · Online only", description: "A focused three-hour workshop for betrayed partners.", programs: ["betrayed-program"] },
  { title: "Unfaithful 3 Hour Workshop", kind: "workshop", format: "Live · Online only", description: "A focused three-hour workshop for unfaithful partners.", programs: ["unfaithful-program"] },
  { title: "Live Couples Workshop", kind: "intensive", format: "Live · In person or virtual", description: "Three days of intensive work together as a couple.", programs: ["couple-program"] },
] as const;
for (const [i, e] of EVENTS.entries()) {
  const { data: found } = await admin.from("program_events").select("id").eq("org_id", org.id).eq("title", e.title).maybeSingle();
  const ev = found ?? must(await admin.from("program_events").insert({ org_id: org.id, title: e.title, kind: e.kind, format: e.format, description: e.description, schedule_text: "Schedule coming soon", position: i }).select("id").single(), "event")!;
  await admin.from("product_events").delete().eq("event_id", ev.id);
  must(await admin.from("product_events").insert(e.programs.map((s) => ({ product_id: productId(s), event_id: ev.id, org_id: org.id }))), "product events");
}

// ---- Sessions: one clearly-labelled mock therapist on a simulated calendar ----
await admin.from("payroll_settings").upsert({ org_id: org.id }, { onConflict: "org_id", ignoreDuplicates: true });
const { data: st0 } = await admin.from("session_types").select("id").eq("org_id", org.id).eq("name", "1-on-1 Therapy Session").maybeSingle();
const sessionType = st0 ?? must(await admin.from("session_types").insert({ org_id: org.id, name: "1-on-1 Therapy Session", duration_minutes: 60, price_cents: 20000 }).select("id").single(), "session type")!;
const weekday = [["09:00", "17:00"]];
const { data: th0 } = await admin.from("therapists").select("id").eq("org_id", org.id).eq("is_mock", true).maybeSingle();
const therapist = th0 ?? must(await admin.from("therapists").insert({
  org_id: org.id, display_name: "Mock Therapist (Test)", is_mock: true, timezone: "America/New_York", session_minutes: 60, buffer_minutes: 15, min_notice_hours: 24, max_days_out: 60,
  weekly_hours: { "1": weekday, "2": weekday, "3": weekday, "4": weekday, "5": weekday },
}).select("id").single(), "therapist")!;

const { data: col } = await admin.from("download_collections").select("id").eq("org_id", org.id).eq("title", "Getting Started").maybeSingle();
if (!col) must(await admin.from("download_collections").insert({ org_id: org.id, title: "Getting Started", description: "Free resources for every member.", access: "free" }), "collection");

must(await admin.from("podcast_episodes").upsert(episodes.map((e) => ({ ...e, org_id: org.id, published: true })), { onConflict: "org_id,key" }), "episodes");

async function user(email: string, first: string, role: "client_admin" | "member") {
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  let u = list.users.find((x) => x.email === email);
  if (!u) u = must(await admin.auth.admin.createUser({ email, password: PW, email_confirm: true }), "user").user!;
  else await admin.auth.admin.updateUserById(u.id, { password: PW });
  await admin.from("profiles").upsert({ id: u.id, email, first_name: first });
  await admin.from("org_members").upsert({ org_id: org.id, user_id: u.id, role }, { onConflict: "org_id,user_id" });
  return u.id;
}
await user("admin@hbt.example", "Hannah", "client_admin");
const memberId = await user("member@hbt.example", "Morgan", "member");

// Test sessions (is_test) so payroll + calendars are not empty. Admin → Sessions → "Delete test data" purges them.
const { count: testCount } = await admin.from("sessions").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("is_test", true);
if (!testCount) {
  const at = (daysFromNow: number, hourUtc: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + daysFromNow); d.setUTCHours(hourUtc, 0, 0, 0); return d; };
  const rows = [[-6, "completed"], [-3, "completed"], [-2, "no_show"], [5, "booked"]] as const;
  for (const [day, status] of rows) {
    const s = at(day, 15);
    must(await admin.from("sessions").insert({ org_id: org.id, member_user_id: memberId, therapist_id: therapist.id, session_type_id: sessionType.id, starts_at: s.toISOString(), ends_at: new Date(s.getTime() + 3600e3).toISOString(), status, source: "test", provider: "simulated", is_test: true }), "test session");
  }
  must(await admin.from("session_credit_ledger").insert({ org_id: org.id, user_id: memberId, delta: 2, reason: "test_credits", is_test: true }), "test credits");
}
console.log("Seeded HBT", org.id, episodes.length, "episodes");
