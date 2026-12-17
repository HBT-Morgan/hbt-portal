// Website quiz widget: origin gate, sanitized questions, server-side scoring (tampered results ignored),
// safety path, /results redirect, all-five grant and GHL tag. Dev server; self-cleaning; no real GHL.
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const BASE = process.env.QA_BASE ?? "http://localhost:8080", ORIGIN = "https://heal.healingbrokentrust.com", PORTAL = "https://portal.healingbrokentrust.com";
const admin = createClient(url, key, { auth: { persistSession: false } });
let pass = 0, fail = 0; const ok = (c: unknown, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const tag = randomBytes(4).toString("hex"), emails: string[] = [];
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!.id as string;
const def = async (slug: string) => (await admin.from("quiz_definitions").select("questions").eq("org_id", org).eq("slug", slug).single()).data!.questions as any[];
let ipn = 0;
const intake = async (body: Record<string, unknown>) => { const r = await fetch(`${BASE}/api/public/free-tools/intake`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.77.${ipn++}.${tag.charCodeAt(1)}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const contact = (e: string) => ({ first_name: "Qa", last_name: "Quiz", full_name: "Qa Quiz", email: e, phone: "+13125550142", source: "free-tools", page_url: `${ORIGIN}/quiz`, submitted_at: new Date().toISOString() });
try {
  const js = await fetch(`${BASE}/widget/quiz.js`); ok(js.status === 200 && (js.headers.get("content-type") ?? "").includes("javascript") && (await js.text()).includes("data-hbt-quiz"), "widget script served");
  for (const slug of ["emotional-affair-quiz", "communication-quiz"]) {
    const g = await fetch(`${BASE}/api/public/free-tools/quiz/${slug}`, { headers: { Origin: ORIGIN } }); const d = await g.json();
    ok(g.status === 200 && d.questions.length === (await def(slug)).length, `${slug}: questions load on allowed origin`);
    const txt = JSON.stringify(d); ok(!/meaning|"value"|"role"|pursue|withdraw|few-signs|many-signs/.test(txt), `${slug}: no scoring meanings or result keys exposed`);
    const bad = await fetch(`${BASE}/api/public/free-tools/quiz/${slug}`, { headers: { Origin: "https://evil.example" } }); ok(bad.status === 403, `${slug}: other origin refused (${bad.status})`);
  }
  // emotional: 10 "true" answers => some-signs (8-15); client claims few-signs/0
  const eq = await def("emotional-affair-quiz"); const ea: Record<string, string> = {};
  eq.forEach((q, n) => { const want = n < 10 ? "true" : "false"; ea[q.id] = String(q.options.findIndex((o: any) => o.meaning === want)); });
  const e1 = `qa-qw-e-${tag}@hbt.example`; emails.push(e1);
  const r1 = await intake({ form_type: "quiz", quiz: "emotional-affair-quiz", answer_format: "index", quiz_result: "few-signs", quiz_score: 0, ...ea, ...contact(e1) });
  ok(r1.status === 200 && r1.body.status === "created", `emotional intake accepted (${r1.status})`);
  ok(r1.body.redirect_url === `${PORTAL}/results/emotional-affair-quiz?welcome=1` && new URL(r1.body.login_url).searchParams.get("redirect_to") === `${PORTAL}/results/emotional-affair-quiz?welcome=1`, "new person auto sign-in lands on /results/emotional-affair-quiz");
  const u1 = (await admin.from("profiles").select("id").eq("email", e1).single()).data!.id;
  const s1 = (await admin.from("quiz_submissions").select("result_key,score,safety_concern").eq("user_id", u1).single()).data!;
  ok(s1.result_key === "some-signs" && s1.score === 10, `server score used, tampered result ignored (${s1.result_key}, ${s1.score})`);
  ok(((await admin.from("resource_access").select("id").eq("user_id", u1)).data ?? []).length === 5, "quiz opt-in grants all five guides");
  const ob = (await admin.from("ghl_outbox").select("payload").eq("user_id", u1).eq("event", "free_tool_claimed")).data ?? [];
  ok(ob.some((o: any) => o.payload?.item_tag === "quiz: emotional-affair-quiz some-signs"), "GHL tag queued with server result");
  // communication: withdraw/pursue + safety yes; client claims pursue-pursue
  const cq = await def("communication-quiz"); const ca: Record<string, string> = {};
  for (const q of cq) { const want = q.role === "self" ? "withdraw" : q.role === "spouse" ? "pursue" : q.role === "safety" ? "safety" : null; const i = want ? q.options.findIndex((o: any) => o.meaning === want) : 0; ca[q.id] = String(i); }
  const e2 = `qa-qw-c-${tag}@hbt.example`; emails.push(e2);
  const r2 = await intake({ form_type: "quiz", quiz: "communication-quiz", answer_format: "index", quiz_result: "pursue-pursue", safety_concern: false, ...ca, ...contact(e2) });
  ok(r2.status === 200, `communication intake accepted (${r2.status})`);
  const u2 = (await admin.from("profiles").select("id").eq("email", e2).single()).data!.id;
  const s2 = (await admin.from("quiz_submissions").select("result_key,safety_concern").eq("user_id", u2).single()).data!;
  ok(s2.result_key === "withdraw-pursue" && s2.safety_concern === true, `communication server-scored with safety flag (${s2.result_key}, ${s2.safety_concern})`);
  // existing account -> sign-in with emailed link
  const r3 = await intake({ form_type: "quiz", quiz: "communication-quiz", answer_format: "index", ...ca, ...contact(e2) });
  ok(r3.status === 200 && !r3.body.login_url && new URL(r3.body.redirect_url).searchParams.get("next") === "/results/communication-quiz?welcome=1", "existing account goes to sign-in, then /results");
  // incomplete widget answers refused
  const partial = { ...ea }; delete partial["q24"];
  const r4 = await intake({ form_type: "quiz", quiz: "emotional-affair-quiz", answer_format: "index", ...partial, ...contact(`qa-qw-x-${tag}@hbt.example`) });
  ok(r4.status === 400, `incomplete answers refused (${r4.status})`);
} finally {
  for (const e of emails) { const u = (await admin.from("profiles").select("id").eq("email", e).maybeSingle()).data; if (!u) continue; for (const t of ["ghl_outbox", "free_tools_deliveries", "free_tools_consents", "quiz_submissions", "resource_access", "org_members"]) await admin.from(t).delete().eq("user_id", u.id); await admin.from("profiles").delete().eq("id", u.id); await admin.auth.admin.deleteUser(u.id); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
}
