/**
 * Healing Guide website-widget QA. HBT-only disposable fixtures; the AI model is never called
 * (gated/rate-limited sessions return before the model) and GHL is never called (QA lead rows
 * are skipped by the outbox worker). Run: bun scripts/qa-widget.ts (needs service-role env).
 */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { gzipSync } from "zlib";
import { ensureSelfServeMember } from "../src/lib/signup.server";
import { isSubstantiveQuestion, sanitizeWidgetAnswer, publicSourceTitle, publicSourceUrl, widgetSystemPrompt, needsWidgetHandoff } from "../src/lib/guide/answer-policy";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const APP = "http://localhost:8080";
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const results: [string, boolean, string?][] = [];
const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const tag = randomBytes(4).toString("hex");
const users: string[] = [], visitorIds: string[] = [], sessionIds: string[] = [], outboxIds: string[] = [], deletionIds: string[] = [];

const { data: org } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
const ORG = org!.id as string;
const { data: original } = await admin.from("guide_widget_settings").select("*").eq("org_id", ORG).single();
const KEY = original!.public_key as string;
const ORIGIN = "http://localhost:8080";
const day = new Date().toISOString().slice(0, 10);
const { data: originalGlobal } = await admin.from("rate_limits").select("*").eq("key", `guide-global:${day}`).maybeSingle();

async function api(path: string, body: Record<string, unknown>, origin: string | null = ORIGIN, key = KEY) {
  return fetch(`${APP}/api/public/guide/${path}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "x-forwarded-for": `qa-widget-${tag}`, "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: JSON.stringify({ ...body, key }),
  });
}

try {
  // Allow the QA origin for the duration of the run only.
  await admin.from("guide_widget_settings").update({ allowed_domains: [...(original!.allowed_domains ?? []), "localhost"] }).eq("org_id", ORG);

  for (const trivial of ["", "hi", "test", "hello!", "thanks"]) check(`non-question classified: ${trivial || "empty"}`, !isSubstantiveQuestion(trivial));
  check("real trust question counted", isSubstantiveQuestion("How do we rebuild trust?"));
  check("file extension removed from display title", publicSourceTitle("What is Limerence.txt") === "What is Limerence");
  check("private portal citation URL rejected", publicSourceUrl("https://portal.healingbrokentrust.com/podcast") === null);
  check("public podcast URL retained", publicSourceUrl("https://healingbrokentrust.com/podcast/1") === "https://healingbrokentrust.com/podcast/1");
  check("internal-page answer sanitized", sanitizeWidgetAnswer("Use the Get Help page on your dashboard. Programs & portal.txt").includes("Get Help") === false && !sanitizeWidgetAnswer("your dashboard").includes("dashboard"));
  const widgetPrompt = widgetSystemPrompt("Healing Guide", "HBT guide", "visitor", ["Every program starts with a free discovery call."]);
  check("public test prompt forbids member navigation", widgetPrompt.includes("NOT inside the portal") && widgetPrompt.includes("Never refer to portal pages") && widgetPrompt.includes("Tap 'Book a call' below"));
  check("programs source is background only", widgetPrompt.includes("Program information is background knowledge, never name or cite that source"));
  check("no-material answer triggers handoff", needsWidgetHandoff("I don't have HBT material on that."));
  // --- Origin and key checks ---
  check("unknown origin rejected", (await api("session", {}, "https://evil.example")).status === 403);
  check("missing origin rejected", (await api("session", {}, null)).status === 403);
  check("wrong widget key rejected", (await api("session", {}, ORIGIN, "wrong-key")).status === 403);
  const okSession = await api("session", {});
  check("allowed origin creates session", okSession.status === 200, String(okSession.status));
  const sess = (await okSession.json()) as { token: string; freeQuestions: number; identified: boolean };
  const { data: sessRow } = await admin.from("guide_sessions").select("id").eq("token", sess.token).single();
  sessionIds.push(sessRow!.id);
  check("session resumes with same token", ((await (await api("session", { token: sess.token })).json()) as { token: string }).token === sess.token);

  const greeting = await api("chat", { token: sess.token, message: "hi" });
  const greetText = await greeting.text();
  check("greeting returns short answer without using a question", greeting.status === 200 && greetText.includes('"counted":false'));
  const { data: afterGreeting } = await admin.from("guide_sessions").select("question_count").eq("id", sessRow!.id).single();
  check("greeting leaves anonymous count at zero", afterGreeting?.question_count === 0);
  // --- On/off switch ---
  await admin.from("guide_widget_settings").update({ enabled: false }).eq("org_id", ORG);
  check("disabled widget rejects", (await api("session", {})).status === 403);
  await admin.from("guide_widget_settings").update({ enabled: true }).eq("org_id", ORG);

  // --- Free-question gate (returns before any AI call) ---
  const { data: gated } = await admin.from("guide_sessions").insert({ org_id: ORG, token: `qa-gated-${tag}`, question_count: sess.freeQuestions }).select("id").single();
  sessionIds.push(gated!.id);
  const gateRes = await api("chat", { token: `qa-gated-${tag}`, message: "How does trust get rebuilt?" });
  check("4th anonymous question hits the soft gate", gateRes.status === 403 && ((await gateRes.json()) as { gate?: boolean }).gate === true, String(gateRes.status));

  // Identified session passes the gate; the global cap (pre-filled) stops it before the AI.
  const leadEmail = `qa-widget-lead-${tag}@hbt.example`;
  const { data: visitor } = await admin.from("guide_visitors").insert({ org_id: ORG, email: leadEmail, first_name: "Qa" }).select("id").single();
  visitorIds.push(visitor!.id);
  const { data: idSess } = await admin.from("guide_sessions").insert({ org_id: ORG, token: `qa-ident-${tag}`, visitor_id: visitor!.id, question_count: 10 }).select("id").single();
  sessionIds.push(idSess!.id);
  const today = new Date().toISOString().slice(0, 10);
  // hit_rate_limit buckets windows by UTC day — pre-fill that exact window so the cap stops the call before the AI.
  const utcMidnight = new Date(`${today}T00:00:00.000Z`).toISOString();
  await admin.from("rate_limits").upsert({ key: `guide-global:${today}`, hits: original!.global_daily_cap, window_start: utcMidnight });
  const capped = await api("chat", { token: `qa-ident-${tag}`, message: "Another question" });
  check("identified visitor passes gate, global cap applies before AI", capped.status === 429, String(capped.status));

  // --- Lead gate endpoint ---
  const gateOk = await api("gate", { token: `qa-gated-${tag}`, firstName: "Qa", lastName: "Widget", email: `qa-widget-gate-${tag}@hbt.example`, phone: "312-555-0142", consent: true, company: "", utm: { utm_source: "qa" }, landingPage: "https://healingbrokentrust.com/qa" });
  check("gate accepts lead", gateOk.status === 200 && ((await gateOk.json()) as { ok?: boolean }).ok === true, String(gateOk.status));
  const { data: newVisitor } = await admin.from("guide_visitors").select("id, consent_at, utm").eq("org_id", ORG).eq("email", `qa-widget-gate-${tag}@hbt.example`).maybeSingle();
  visitorIds.push(newVisitor!.id);
  check("visitor stored with consent and UTM", !!newVisitor?.consent_at && (newVisitor.utm as Record<string, string>)?.utm_source === "qa");
  const { data: linked } = await admin.from("guide_sessions").select("visitor_id").eq("id", gated!.id).single();
  check("session linked to visitor", linked?.visitor_id === newVisitor!.id);
  const { data: outbox } = await admin.from("ghl_outbox").select("id, event, user_id, payload").eq("org_id", ORG).eq("event", "website_lead_captured").order("created_at", { ascending: false }).limit(1).maybeSingle();
  outboxIds.push(outbox!.id);
  check("lead outbox event queued without a member", outbox?.event === "website_lead_captured" && outbox.user_id === null && (outbox.payload as Record<string, unknown>)?.visitor_id === newVisitor!.id);
  const { data: mapping } = await admin.from("ghl_event_mappings").select("add_tags, enabled").eq("org_id", ORG).eq("event", "website_lead_captured").single();
  check("event mapping carries the lead tag", mapping?.enabled === true && mapping.add_tags.includes("website: healing guide lead"));

  // No outbox processing here: live connection must never be exercised by this suite.
  const { data: stillPending } = await admin.from("ghl_outbox").select("status").eq("id", outbox!.id).single();
  check("QA lead remains pending without real GHL calls", stillPending?.status === "pending");

  // Honeypot: fake success, nothing stored.
  const hp = await api("gate", { token: sess.token, firstName: "Bot", email: `qa-widget-hp-${tag}@hbt.example`, phone: "3125550142", consent: true, company: "spammy" });
  const { data: hpVisitor } = await admin.from("guide_visitors").select("id").eq("org_id", ORG).eq("email", `qa-widget-hp-${tag}@hbt.example`).maybeSingle();
  check("honeypot silently stores nothing", hp.status === 200 && !hpVisitor);

  // Per-email rate limit: 4th gate attempt with the same email is blocked.
  for (let i = 0; i < 2; i++) await api("gate", { token: sess.token, firstName: "Qa", email: `qa-widget-gate-${tag}@hbt.example`, phone: "3125550142", consent: true, company: "" });
  check("gate per-email rate limit", (await api("gate", { token: sess.token, firstName: "Qa", email: `qa-widget-gate-${tag}@hbt.example`, phone: "3125550142", consent: true, company: "" })).status === 429);

  // --- Deletion request ---
  const del = await api("delete-request", { email: `qa-widget-gate-${tag}@hbt.example` });
  check("visitor deletion request accepted", del.status === 200, String(del.status));
  const { data: delRow } = await admin.from("deletion_requests").select("id, visitor_id").eq("org_id", ORG).eq("visitor_id", newVisitor!.id).eq("status", "pending").maybeSingle();
  deletionIds.push(delRow!.id);
  check("deletion task created for the visitor", delRow?.visitor_id === newVisitor!.id);
  const delUnknown = await api("delete-request", { email: `qa-widget-nobody-${tag}@hbt.example` });
  check("unknown email gets the same response (no enumeration)", delUnknown.status === 200);

  // --- Retention ---
  const old = new Date(Date.now() - 8 * 86400e3).toISOString();
  const veryOld = new Date(Date.now() - 200 * 86400e3).toISOString();
  const { data: anonOld } = await admin.from("guide_sessions").insert({ org_id: ORG, token: `qa-old-anon-${tag}`, created_at: old, updated_at: old }).select("id").single();
  const { data: identOld } = await admin.from("guide_sessions").insert({ org_id: ORG, token: `qa-old-ident-${tag}`, visitor_id: visitor!.id, created_at: veryOld, updated_at: veryOld }).select("id").single();
  sessionIds.push(anonOld!.id, identOld!.id);
  const { data: deleted } = await admin.rpc("guide_widget_retention");
  const { data: survivors } = await admin.from("guide_sessions").select("id").in("id", [anonOld!.id, identOld!.id]);
  check("retention deletes 7-day anonymous and aged identified sessions", (deleted ?? 0) >= 2 && (survivors ?? []).length === 0, String(deleted));
  const { data: kept } = await admin.from("guide_sessions").select("id").eq("id", sessRow!.id).maybeSingle();
  check("recent sessions are kept", kept?.id === sessRow!.id);

  // --- Visitor-to-member linking at sign-up ---
  const memberEmail = `qa-widget-member-${tag}@hbt.example`;
  const { data: linkVisitor } = await admin.from("guide_visitors").insert({ org_id: ORG, email: memberEmail, first_name: "Qa" }).select("id").single();
  visitorIds.push(linkVisitor!.id);
  const u = (await admin.auth.admin.createUser({ email: memberEmail, password: randomBytes(12).toString("hex") + "Aa1!", email_confirm: true })).data.user!;
  users.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email: memberEmail });
  await ensureSelfServeMember(admin, ORG, u.id);
  const { data: linkedVisitor } = await admin.from("guide_visitors").select("member_user_id").eq("id", linkVisitor!.id).single();
  check("sign-up links the visitor history to the member", linkedVisitor?.member_user_id === u.id);

  // --- Privacy: nobody reads widget data through the Data API ---
  const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
  const member = createClient(URL_, ANON, { auth: { persistSession: false } });
  await member.auth.signInWithPassword({ email: memberEmail, password: "nope" }).catch(() => undefined);
  check("anon reads zero visitor rows", ((await anon.from("guide_visitors").select("id").limit(5)).data ?? []).length === 0);
  check("anon reads zero session rows", ((await anon.from("guide_sessions").select("id").limit(5)).data ?? []).length === 0);
  check("anon reads zero message rows", ((await anon.from("guide_messages").select("id").limit(5)).data ?? []).length === 0);
  check("anon cannot insert a session", !!(await anon.from("guide_sessions").insert({ org_id: ORG, token: `qa-forge-${tag}` })).error);
  // Signed-in non-admin member (fresh password sign-in).
  const pw = randomBytes(12).toString("hex") + "Aa1!";
  await admin.auth.admin.updateUserById(u.id, { password: pw });
  await member.auth.signInWithPassword({ email: memberEmail, password: pw });
  check("member cannot read visitor rows", ((await member.from("guide_visitors").select("id").limit(1)).data ?? []).length === 0);
  check("member cannot read widget messages", ((await member.from("guide_messages").select("content").limit(1)).data ?? []).length === 0);
  // Admin aggregate stats never include conversation text.
  const { data: msgs } = await admin.from("guide_messages").select("content").eq("org_id", ORG).limit(1);
  if (msgs?.length) {
    const { data: statsProbe } = await admin.from("guide_sessions").select("id, domain, visitor_id, question_count, created_at").eq("org_id", ORG).limit(5);
    check("admin aggregate shape contains no message content", !JSON.stringify(statsProbe).includes(msgs[0]!.content.slice(0, 24)));
  }

  // --- Embed script ---
  const js = await fetch(`${APP}/widget/healing-guide.js`);
  const jsText = await js.text();
  check("widget script served as JavaScript", js.status === 200 && (js.headers.get("content-type") ?? "").includes("javascript"));
  check("widget script under 40KB gzipped", gzipSync(jsText).length < 40 * 1024, `${gzipSync(jsText).length} bytes`);
  check("widget script carries the heart mark and 988 notice", jsText.includes("988") && jsText.includes("M12 15.8"));
} catch (error) {
  check("script error", false, error instanceof Error ? error.message : String(error));
} finally {
  if (original) await admin.from("guide_widget_settings").update({ enabled: original.enabled, allowed_domains: original.allowed_domains, free_questions: original.free_questions, identified_daily_limit: original.identified_daily_limit, global_daily_cap: original.global_daily_cap, lead_tag: original.lead_tag }).eq("org_id", ORG);
  if (deletionIds.length) await admin.from("deletion_requests").delete().in("id", deletionIds);
  if (sessionIds.length) await admin.from("guide_sessions").delete().in("id", sessionIds);
  if (visitorIds.length) await admin.from("guide_visitors").delete().in("id", visitorIds);
  if (outboxIds.length) await admin.from("ghl_outbox").delete().in("id", outboxIds);
  const today = new Date().toISOString().slice(0, 10);
  if (originalGlobal) await admin.from("rate_limits").upsert(originalGlobal);
  else await admin.from("rate_limits").delete().eq("key", `guide-global:${day}`);
  if (users.length) {
    await admin.from("org_members").delete().in("user_id", users);
    await admin.from("ghl_outbox").delete().in("user_id", users);
    await admin.from("profiles").delete().in("id", users);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }
  const { count } = await admin.from("guide_visitors").select("id", { count: "exact", head: true }).like("email", `qa-widget-%-${tag}@hbt.example`);
  check("cleanup left no widget fixtures", (count ?? 0) === 0);
}
for (const [name, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && info ? `  (${info})` : ""}`);
const failures = results.filter((r) => !r[1]);
console.log(`\n${results.length - failures.length}/${results.length} passed`);
process.exit(failures.length ? 1 : 0);
