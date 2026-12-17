// Disposable admin for the Guide bulk-import browser check (live site). Run, then `cleanup` (removes its sources + files).
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { elevate } from "./qa-mfa";
const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!, anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
if (!url || !key || !anon) throw new Error("Credentials unavailable");
const admin = createClient(url, key, { auth: { persistSession: false } });
mkdirSync("/tmp/browser/guide-import", { recursive: true });
const file = "/tmp/browser/guide-import/fixtures.json";
if (process.argv[2] === "cleanup") {
  const d = JSON.parse(readFileSync(file, "utf8"));
  const { data: srcs } = await admin.from("mend_sources").select("id, file_path, file_bucket").in("created_by", d.users);
  for (const s of srcs ?? []) { if (s.file_path) await admin.storage.from(s.file_bucket).remove([s.file_path]); await admin.from("mend_sources").delete().eq("id", s.id); }
  console.log(`removed ${srcs?.length ?? 0} test sources`);
  for (const id of d.users) {
    for (const t of ["session_credit_ledger", "session_credit_lots", "ghl_outbox", "member_entitlements", "org_members"]) await admin.from(t).delete().eq("user_id", id);
    await admin.from("profiles").delete().eq("id", id);
    await admin.auth.admin.deleteUser(id);
  }
  console.log("Guide import browser fixtures removed");
} else {
  const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
  const tag = randomBytes(4).toString("hex"), pw = randomBytes(18).toString("hex") + "Aa1!";
  const users: string[] = [];
  async function user(label: string, staff: boolean) {
    const email = `qa-guideimp-${label}-${tag}@hbt.example`;
    const u = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true })).data.user!;
    users.push(u.id);
    await admin.from("profiles").upsert({ id: u.id, email, first_name: "Sam" });
    await admin.from("org_members").insert({ org_id: org.id, user_id: u.id, role: staff ? "client_admin" : "member" });
    const c = createClient(url, anon, { auth: { persistSession: false } });
    await c.auth.signInWithPassword({ email, password: pw });
    if (staff) await elevate(c);
    return { id: u.id, email, session: (await c.auth.getSession()).data.session };
  }
  const a = await user("admin", true), m = await user("member", false);
  writeFileSync(file, JSON.stringify({ users, tag, memberEmail: m.email, admin: a.session, member: m.session, storageKey: `sb-${new URL(url).hostname.split(".")[0]}-auth-token` }), { mode: 0o600 });
  console.log("Guide import browser fixtures ready");
}
