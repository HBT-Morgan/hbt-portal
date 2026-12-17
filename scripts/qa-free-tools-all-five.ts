// One opt-in = all five guides, member auto-grant, signed PDF access, and the website snippet.
// Runs against the dev server; self-cleaning; never calls real GHL (qa-…@hbt.example deliveries are skipped).
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { buildOptInSnippet } from "../src/lib/free-tools/embed-snippet";
import { SMS_CONSENT } from "../src/lib/free-tools/quiz";
const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!, anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const BASE = process.env.QA_BASE ?? "http://localhost:8080", ORIGIN = "https://heal.healingbrokentrust.com";
const admin = createClient(url, key, { auth: { persistSession: false } });
const FIVE = ["apology-template", "affair-partner-letter", "21-things", "talking-to-children", "first-steps"];
let pass = 0, fail = 0; const ok = (c: unknown, m: string) => { if (c) pass++; else fail++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const tag = randomBytes(4).toString("hex"), uids: string[] = [];
const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!.id as string;
const rows = async (id: string) => (await admin.from("resource_access").select("resource_slug,source").eq("user_id", id)).data ?? [];
try {
  const s = await admin.from("free_tools_settings").select("allowed_origins").eq("org_id", org).single();
  ok(s.data?.allowed_origins.includes(ORIGIN), `allowed origins include ${ORIGIN}: ${s.data?.allowed_origins.join(", ")}`);
  // 1. intake for one slug grants all five
  const email = `qa-ft5-${tag}@hbt.example`;
  const r = await fetch(`${BASE}/api/public/free-tools/intake`, { method: "POST", headers: { "Content-Type": "application/json", Origin: ORIGIN, "x-forwarded-for": `10.9.${tag.charCodeAt(0)}.1` }, body: JSON.stringify({ form_type: "template", lead_magnet: "21-things", first_name: "Qa", last_name: "Five", full_name: "Qa Five", email, phone: "+13125550142", source: "free-tools", page_url: `${ORIGIN}/21-things`, submitted_at: new Date().toISOString() }) });
  const body = await r.json();
  ok(r.status === 200 && body.status === "created" && body.login_url, `intake created account (${r.status})`);
  ok(String(body.redirect_url).endsWith("/resources/21-things?welcome=1"), "destination stays on the opted-in guide with welcome flag");
  const uid = (await admin.from("profiles").select("id").eq("email", email).single()).data!.id; uids.push(uid);
  const got = await rows(uid);
  ok(FIVE.every((f) => got.some((g) => g.resource_slug === f)), `opt-in for one slug granted all five (${got.length})`);
  ok(got.find((g) => g.resource_slug === "21-things")?.source === "free-tools" && got.filter((g) => g.source !== "free-tools").length === 4, "chosen slug attributed as free-tools; the other four are the free grant");
  // 2. any new member gets all five
  const m = (await admin.auth.admin.createUser({ email: `qa-ft5m-${tag}@hbt.example`, password: `${tag}Aa1!${tag}xyz`, email_confirm: true })).data.user!; uids.push(m.id);
  await admin.from("profiles").upsert({ id: m.id, email: m.email });
  await admin.from("org_members").insert({ org_id: org, user_id: m.id, role: "member" });
  ok((await rows(m.id)).length === 5, "new member automatically has all five");
  // 3. signed PDF: works for member, refused signed out
  const mc = createClient(url, anon, { auth: { persistSession: false } });
  await mc.auth.signInWithPassword({ email: m.email!, password: `${tag}Aa1!${tag}xyz` });
  const assets = (await mc.from("resource_assets").select("slug,pdf_path").eq("org_id", org)).data ?? [];
  ok(assets.length === 5 && assets.every((a) => a.pdf_path), "member sees all five assets with a stored PDF");
  for (const a of assets) {
    const sig = await mc.storage.from("free-resources").createSignedUrl(a.pdf_path!, 60);
    const f = sig.data ? await fetch(sig.data.signedUrl) : null;
    ok(f?.status === 200 && (f.headers.get("content-type") ?? "").includes("pdf"), `member signed PDF opens: ${a.slug}`);
  }
  const ac = createClient(url, anon, { auth: { persistSession: false } });
  const anonSig = await ac.storage.from("free-resources").createSignedUrl(assets[0]!.pdf_path!, 60);
  ok(!anonSig.data, "signed out cannot get a signed PDF link");
  const raw = await fetch(`${url}/storage/v1/object/authenticated/free-resources/${assets[0]!.pdf_path}`, { headers: { apikey: anon } });
  ok(raw.status >= 400, `signed-out direct file request refused (${raw.status})`);
  // 4. snippet fixture for the browser check
  writeFileSync("/tmp/browser/ft5/snippet.html", `<!doctype html><html><body>${buildOptInSnippet(`${BASE}/api/public/free-tools/intake`, SMS_CONSENT, "first-steps")}</body></html>`);
  writeFileSync("/tmp/browser/ft5/email.txt", `qa-ft5s-${tag}@hbt.example`);
} finally {
  if (process.argv[2] !== "keep") for (const id of uids) { for (const t of ["ghl_outbox", "free_tools_deliveries", "free_tools_consents", "resource_access", "org_members"]) await admin.from(t).delete().eq("user_id", id); await admin.from("profiles").delete().eq("id", id); await admin.auth.admin.deleteUser(id); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
}
