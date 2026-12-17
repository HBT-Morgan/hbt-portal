// Disposable member for the home page browser check. `bun scripts/qa-home-browser-fixtures.ts [enroll|cleanup]`
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!, anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
if (!url || !key || !anon) throw new Error("Credentials unavailable");
const admin = createClient(url, key, { auth: { persistSession: false } });
mkdirSync("/tmp/browser/home", { recursive: true });
const file = "/tmp/browser/home/session.json";
const mode = process.argv[2];
if (mode === "cleanup") {
  const d = JSON.parse(readFileSync(file, "utf8"));
  for (const t of ["ghl_outbox", "member_entitlements", "org_members", "audit_log"]) await admin.from(t).delete().eq("user_id", d.uid);
  await admin.from("profiles").delete().eq("id", d.uid);
  await admin.auth.admin.deleteUser(d.uid);
  console.log("Home fixture removed");
} else if (mode === "enroll") {
  const d = JSON.parse(readFileSync(file, "utf8"));
  const p = (await admin.from("products").select("id").eq("org_id", d.org).eq("slug", "couple-program").single()).data!;
  const r = await admin.from("member_entitlements").insert({ org_id: d.org, user_id: d.uid, product_id: p.id, status: "active", source: "manual" } as never);
  if (r.error) throw r.error;
  console.log("Enrolled");
} else {
  const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
  const email = `qa-home-${randomBytes(5).toString("hex")}@hbt.example`, pw = randomBytes(18).toString("hex") + "Aa1!";
  const u = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { first_name: "Jane" } })).data.user!;
  await admin.from("profiles").upsert({ id: u.id, email, first_name: "Jane" });
  await admin.from("org_members").insert({ org_id: org.id, user_id: u.id, role: "member" });
  const s = (await createClient(url, anon, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password: pw })).data.session;
  writeFileSync(file, JSON.stringify({ uid: u.id, org: org.id, session: s, storageKey: `sb-${new URL(url).hostname.split(".")[0]}-auth-token` }), { mode: 0o600 });
  console.log("Home fixture ready");
}
