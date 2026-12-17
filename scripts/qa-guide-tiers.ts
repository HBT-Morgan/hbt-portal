/** Healing Guide audience-tier QA. Disposable HBT fixtures, synthetic embeddings; never calls GHL or the AI. Run: bun scripts/qa-guide-tiers.ts */
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "crypto";
import { resolveScope, matchScoped, findNudge } from "../src/lib/mend/tiers.server";
import { renderNudge } from "../src/lib/mend/tiers";

const URL_ = process.env.SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL_, SR, { auth: { persistSession: false } });
const tag = randomBytes(4).toString("hex"), pw = randomBytes(16).toString("hex") + "A!";
const users: string[] = [], sources: string[] = [];
const results: [string, boolean, string?][] = []; const check = (n: string, ok: boolean, info?: string) => results.push([n, ok, info]);
const vec = (dim: number) => { const v = new Array(3072).fill(0); v[dim] = 1; return v; };
const PHRASES = { public: `QA-PUBLIC-LANTERN-${tag}`, members: `QA-MEMBERS-COMPASS-${tag}`, product: `QA-COUPLE-HARBOR-${tag}` };
const DIMS = { public: 3001, members: 3002, product: 3003 };

const org = (await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single()).data!;
const settingsBefore = (await admin.from("mend_settings").select("suggest_paid_lessons").eq("org_id", org.id).single()).data;
async function member(label: string) {
  const email = `qa-tiers-${label}-${tag}@hbt.example`;
  const u = (await admin.auth.admin.createUser({ email, password: pw, email_confirm: true })).data.user!; users.push(u.id);
  await admin.from("profiles").upsert({ id: u.id, email, first_name: label });
  await admin.from("org_members").insert({ org_id: org.id, user_id: u.id, role: "member" });
  const c = createClient(URL_, ANON, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email, password: pw });
  return { id: u.id, c };
}
async function seed(tier: "public" | "members" | "product") {
  const s = (await admin.from("mend_sources").insert({ org_id: org.id, source_type: "file", audience: "general", access_tier: tier, product_identifiers: tier === "product" ? ["couple-program"] : [], title: `QA tier ${tier} ${tag}`, status: "indexed", file_path: `qa/${tag}-${tier}.pdf`, file_bucket: "knowledge-files", members_can_open: true }).select("id").single()).data!;
  sources.push(s.id);
  await admin.from("mend_chunks").insert({ org_id: org.id, source_id: s.id, chunk_index: 0, content: `${PHRASES[tier]} approved HBT QA text.`, embedding: JSON.stringify(vec(DIMS[tier])), token_count: 10 });
  return s.id;
}
const texts = async (ctx: any, dim: number) => ((await matchScoped(admin, org.id, vec(dim), ctx, 20)).data ?? []).map((r: any) => r.content as string).join(" | ");
const sees = (all: string, tier: keyof typeof PHRASES) => all.includes(PHRASES[tier]);

try {
  const ids = { public: await seed("public"), members: await seed("members"), product: await seed("product") };
  const free = await member("free"), enrolled = await member("couple");
  const couple = (await admin.from("products").select("id").eq("org_id", org.id).eq("slug", "couple-program").single()).data!;
  await admin.from("member_entitlements").insert({ org_id: org.id, user_id: enrolled.id, product_id: couple.id, status: "active", source: "manual" });
  await admin.from("mend_settings").update({ suggest_paid_lessons: true }).eq("org_id", org.id);

  // Website widget: public only.
  const widget = { scope: "public" as const, owned: [], uid: null };
  const w = [await texts(widget, DIMS.public), await texts(widget, DIMS.members), await texts(widget, DIMS.product)].join(" ");
  check("widget sees public source", sees(w, "public"));
  check("widget never sees members source", !sees(w, "members"));
  check("widget never sees product source", !sees(w, "product"));

  // Free member: public + members; nudge, not text, for the couple phrase.
  const freeCtx = await resolveScope(admin, org.id, free.id, false);
  const f = [await texts(freeCtx, DIMS.public), await texts(freeCtx, DIMS.members), await texts(freeCtx, DIMS.product)].join(" ");
  check("free member sees public + members", sees(f, "public") && sees(f, "members"));
  check("free member never receives couple text", !sees(f, "product"));
  const nudge = await findNudge(admin, org.id, vec(DIMS.product), freeCtx);
  check("free member gets a nudge for couple question", !!nudge && nudge.sourceId === ids.product && nudge.href === "/home", nudge?.text);
  check("nudge carries no paid text", !!nudge && !nudge.text.includes(PHRASES.product));
  check("no nudge for an unrelated question", (await findNudge(admin, org.id, vec(DIMS.members), freeCtx)) === null);
  await admin.from("mend_settings").update({ suggest_paid_lessons: false }).eq("org_id", org.id);
  check("toggle off disables nudges", (await findNudge(admin, org.id, vec(DIMS.product), freeCtx)) === null);
  await admin.from("mend_settings").update({ suggest_paid_lessons: true }).eq("org_id", org.id);
  check("widget scope never nudges", (await findNudge(admin, org.id, vec(DIMS.product), { ...widget, canNudge: false })) === null);

  // Enrolled member: couple text, no nudge.
  const enrolledCtx = await resolveScope(admin, org.id, enrolled.id, false);
  check("enrolled member owns couple-program", enrolledCtx.owned.includes("couple-program"), enrolledCtx.owned.join(","));
  check("enrolled member receives couple text", sees(await texts(enrolledCtx, DIMS.product), "product"));
  check("enrolled member gets no nudge for owned content", (await findNudge(admin, org.id, vec(DIMS.product), enrolledCtx)) === null);

  // Admin preview.
  const asAdmin = (p?: string) => resolveScope(admin, org.id, free.id, true, p);
  check("admin default sees everything", sees(await texts(await asAdmin(), DIMS.product), "product"));
  check("admin preview public hides members/product", !sees([await texts(await asAdmin("public"), DIMS.members), await texts(await asAdmin("public"), DIMS.product)].join(" "), "members") && !sees(await texts(await asAdmin("public"), DIMS.product), "product"));
  check("admin preview free member hides couple text", !sees(await texts(await asAdmin("member"), DIMS.product), "product"));
  check("admin preview member with Couple Program sees couple text", sees(await texts(await asAdmin("product:couple-program"), DIMS.product), "product"));
  check("non-admin cannot use preview to widen access", !sees(await texts(await resolveScope(admin, org.id, free.id, false, "product:couple-program"), DIMS.product), "product"));

  // File chips follow the same rule.
  const { authorizeGuideFile } = await import("../src/lib/mend/files.server");
  const err = async (c: any, uid: string, id: string) => { try { await authorizeGuideFile(c, uid, id); return "ok"; } catch (e) { return (e as Error).message; } };
  check("free member cannot open product-tier file", (await err(free.c, free.id, ids.product)) === "Forbidden");
  check("free member passes tier check for members file", (await err(free.c, free.id, ids.members)) !== "Forbidden");
  check("enrolled member passes tier check for product file", (await err(enrolled.c, enrolled.id, ids.product)) !== "Forbidden");

  // Locked-source RPCs are not callable by members.
  check("members cannot call scoped match directly", !!(await free.c.rpc("match_mend_chunks_scoped", { _org: org.id, _embedding: JSON.stringify(vec(1)), _count: 3, _scope: "all", _owned: [], _uid: free.id })).error);
  check("members cannot call locked-source lookup", !!(await free.c.rpc("match_mend_locked_sources", { _org: org.id, _embedding: JSON.stringify(vec(1)), _owned: [], _uid: free.id })).error);
  check("nudge template renders link", renderNudge("This is covered in depth in {where}.", "Couple Program: Repair", "/home") === "This is covered in depth in [Couple Program: Repair](/home).");
  check("template without {where} falls back", renderNudge("bad", "X", "/w").includes("[X](/w)"));
} catch (e) { check("script error", false, e instanceof Error ? e.message : String(e)); }
finally {
  await admin.from("mend_settings").update({ suggest_paid_lessons: settingsBefore?.suggest_paid_lessons ?? true }).eq("org_id", org.id);
  if (sources.length) await admin.from("mend_sources").delete().in("id", sources);
  if (users.length) { await admin.from("member_entitlements").delete().in("user_id", users); await admin.from("audit_log").select("id").limit(0); await admin.from("ghl_outbox").delete().in("user_id", users); await admin.from("org_members").delete().in("user_id", users); await admin.from("profiles").delete().in("id", users); for (const id of users) await admin.auth.admin.deleteUser(id); }
  const left = await admin.from("mend_sources").select("id", { count: "exact", head: true }).like("title", `QA tier % ${tag}`);
  const leftUsers = await admin.from("profiles").select("id", { count: "exact", head: true }).like("email", `qa-tiers-%-${tag}@hbt.example`);
  check("cleanup left no fixtures", (left.count ?? 0) === 0 && (leftUsers.count ?? 0) === 0);
}
for (const [n, ok, info] of results) console.log(`${ok ? "PASS" : "FAIL"}  ${n}${!ok && info ? `  (${info})` : ""}`);
const failures = results.filter((r) => !r[1]); console.log(`\n${results.length - failures.length}/${results.length} passed`); process.exit(failures.length ? 1 : 0);
