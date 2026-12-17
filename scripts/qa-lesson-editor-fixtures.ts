// Disposable admin + member + draft course for the lesson editor browser check.
// `bun scripts/qa-lesson-editor-fixtures.ts` then `... cleanup`
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { elevate } from "./qa-mfa";
const url = process.env.SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!, anon = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
if (!url || !key || !anon) throw new Error("Credentials unavailable");
const admin = createClient(url, key, { auth: { persistSession: false } });
mkdirSync("/tmp/browser/lesson", { recursive: true });
const file = "/tmp/browser/lesson/fixtures.json";
if (process.argv[2] === "cleanup") {
  const d = JSON.parse(readFileSync(file, "utf8"));
  const { data: res } = await admin.from("lesson_resources").select("file_path").eq("course_id", d.course);
  const paths = (res ?? []).map((r) => r.file_path).filter(Boolean) as string[];
  // Plus every media file uploaded into the lesson folder (images, audio, thumbnails, video).
  const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
  const folder = `${org.id}/${d.course}/${d.lesson}`;
  const { data: listed } = await admin.storage.from("lesson-files").list(folder, { limit: 1000 });
  paths.push(...(listed ?? []).map((o) => `${folder}/${o.name}`));
  if (paths.length) await admin.storage.from("lesson-files").remove(paths);
  for (const t of ["lesson_resources", "lesson_progress", "lessons", "modules", "course_enrollments"]) await admin.from(t).delete().eq("course_id", d.course);
  await admin.from("courses").delete().eq("id", d.course);
  for (const id of d.users) {
    for (const t of ["ghl_outbox", "member_entitlements", "org_members"]) await admin.from(t).delete().eq("user_id", id);
    await admin.from("profiles").delete().eq("id", id);
    await admin.auth.admin.deleteUser(id);
  }
  console.log("Lesson editor fixtures removed");
} else {
  const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
  const tag = randomBytes(4).toString("hex"), pw = randomBytes(18).toString("hex") + "Aa1!";
  const users: string[] = [];
  async function user(label: string, staff: boolean) {
    const email = `qa-lesson-${label}-${tag}@hbt.example`;
    const u = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true })).data.user!;
    users.push(u.id);
    await admin.from("profiles").upsert({ id: u.id, email, first_name: "Sam" });
    await admin.from("org_members").insert({ org_id: org.id, user_id: u.id, role: staff ? "client_admin" : "member" });
    const c = createClient(url, anon, { auth: { persistSession: false } });
    await c.auth.signInWithPassword({ email, password: pw });
    if (staff) await elevate(c);
    return { id: u.id, session: (await c.auth.getSession()).data.session };
  }
  const a = await user("admin", true), m = await user("member", false);
  const slug = `qa-lesson-${tag}`;
  const course = (await admin.from("courses").insert({ org_id: org.id, title: `QA Lesson Course ${tag}`, slug, status: "published" }).select("id").single()).data!;
  const mod = (await admin.from("modules").insert({ org_id: org.id, course_id: course.id, title: "QA Module", position: 0 }).select("id").single()).data!;
  const lesson = (await admin.from("lessons").insert({ org_id: org.id, course_id: course.id, module_id: mod.id, title: "QA Draft Lesson", status: "draft", position: 0, video_type: "none", content: "Old plain line\n\nSecond para" }).select("id").single()).data!;
  const e = await admin.from("course_enrollments").insert({ org_id: org.id, course_id: course.id, user_id: m.id, access_status: "active" } as never);
  if (e.error) throw e.error;
  // A program entitlement so Home shows the MasterClass "Continue" card.
  const prog = (await admin.from("products").select("id").eq("org_id", org.id).eq("slug", "couple-program").single()).data!;
  const ent = await admin.from("member_entitlements").insert({ org_id: org.id, user_id: m.id, product_id: prog.id, status: "active", source: "manual" } as never);
  if (ent.error) throw ent.error;
  writeFileSync(file, JSON.stringify({ users, course: course.id, slug, lesson: lesson.id, admin: a.session, member: m.session, storageKey: `sb-${new URL(url).hostname.split(".")[0]}-auth-token` }), { mode: 0o600 });
  console.log("Lesson editor fixtures ready");
}
