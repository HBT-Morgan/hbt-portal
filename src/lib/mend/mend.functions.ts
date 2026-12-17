import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

const audience = z.enum(["betrayed", "unfaithful", "couples", "general"]);
const tierInput = { accessTier: z.enum(["public", "members", "product"]).default("members"), productIdentifiers: z.array(z.string().regex(/^[a-z0-9-]+$/).max(80)).max(20).default([]) };

/** Validates product identifiers against real products (plus "workshop"); product tier needs at least one. */
async function checkTier(admin: any, orgId: string, tier: "public" | "members" | "product", ids: string[]) {
  if (tier !== "product") return [] as string[];
  const unique = [...new Set(ids)];
  if (!unique.length) throw new Error("Choose at least one program");
  const { data } = await admin.from("products").select("slug").eq("org_id", orgId);
  const valid = new Set<string>(["workshop", ...((data ?? []).map((p: { slug: string }) => p.slug))]);
  const bad = unique.filter((id) => !valid.has(id));
  if (bad.length) throw new Error(`Unknown program: ${bad.join(", ")}`);
  return unique;
}

async function adminContext(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: allowed } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id });
  if (!allowed) throw new Error("Forbidden");
  return org.id as string;
}

export const getMendMemberConfig = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: member } = await context.supabase.from("org_members").select("user_id").eq("org_id", org.id).eq("user_id", context.userId).maybeSingle();
  if (!member) {
    const { data: isSuper } = await context.supabase.rpc("is_super_admin", { _uid: context.userId });
    if (!isSuper) return { ready: false };
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  try { const { rebuildProgramsSource } = await import("@/lib/mend/programs.server"); await rebuildProgramsSource(supabaseAdmin, org.id); } catch (e) { console.error("programs source refresh failed", e instanceof Error ? e.message : e); }
  const { count } = await supabaseAdmin.from("mend_sources").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "indexed");
  return { ready: (count ?? 0) > 0 };
});

export const getMendAdmin = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [settings, sources, usage, products] = await Promise.all([
    supabaseAdmin.from("mend_settings").select("*").eq("org_id", orgId).single(),
    supabaseAdmin.from("mend_sources").select("id, source_type, audience, title, source_url, podcast_episode_id, lesson_id, status, error, chunk_count, updated_at, file_path, file_size, file_mime, file_bucket, members_can_open, display_title, access_tier, product_identifiers, file_hash, ocr_pages_total, ocr_pages_done, ocr_ai_pages, ocr_used, original_filename").eq("org_id", orgId).order("created_at", { ascending: false }),
    context.supabase.rpc("mend_admin_usage", { _org: orgId }),
    supabaseAdmin.from("products").select("slug, name").eq("org_id", orgId).order("position"),
  ]);
  const { recoverStaleFiles } = await import("./jobs.server");
  await recoverStaleFiles(supabaseAdmin, orgId);
  const { data: jobs, error: jobsError } = await supabaseAdmin.from("mend_file_jobs").select("source_id,stage,chunks_done,chunks_total,seconds_done,seconds_total,ai_seconds,error").eq("org_id", orgId);
  if (jobsError) throw jobsError;
  const programs = [...(products.data ?? []).map((p) => ({ id: p.slug, name: p.name })), { id: "workshop", name: "Live Couples Workshop" }];
  return { settings: settings.data, sources: (sources.data ?? []).map((s) => ({ ...s, job: jobs?.find((j) => j.source_id === s.id) ?? null })), usage: usage.data, programs };
});

export const saveMendSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ displayName: z.string().min(1).max(60), tagline: z.string().min(1).max(220), accessMode: z.enum(["all_members", "program_owners"]), dailyMessageLimit: z.number().int().min(1).max(500), privacyNotice: z.string().min(20).max(4000).optional(), iconUrl: z.string().url().nullable().optional(), suggestPaidLessons: z.boolean().optional(), nudgeTemplate: z.string().trim().min(10).max(240).refine((t) => t.includes("{where}"), "Template must include {where}").optional() }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("mend_settings").upsert({ org_id: orgId, display_name: data.displayName, tagline: data.tagline, access_mode: data.accessMode, daily_message_limit: data.dailyMessageLimit, ...(data.privacyNotice ? { privacy_notice: data.privacyNotice } : {}), ...(data.iconUrl !== undefined ? { icon_url: data.iconUrl } : {}), ...(data.suggestPaidLessons !== undefined ? { suggest_paid_lessons: data.suggestPaidLessons } : {}), ...(data.nudgeTemplate ? { nudge_template: data.nudgeTemplate } : {}), updated_at: new Date().toISOString() });
  if (error) throw error;
  return { ok: true };
});

export const addMendTextSource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ title: z.string().min(1).max(200), content: z.string().min(20).max(2_000_000), sourceType: z.enum(["file", "pasted_text", "podcast", "youtube", "lesson"]).default("pasted_text"), audience: audience.default("general"), sourceUrl: z.string().url().nullable().optional(), filePath: z.string().nullable().optional(), podcastEpisodeId: z.string().uuid().nullable().optional(), lessonId: z.string().uuid().nullable().optional(), ...tierInput }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const productIdentifiers = await checkTier(supabaseAdmin, orgId, data.accessTier, data.productIdentifiers);
  const { data: source, error } = await supabaseAdmin.from("mend_sources").insert({ org_id: orgId, source_type: data.sourceType, audience: data.audience, access_tier: data.accessTier, product_identifiers: productIdentifiers, title: data.title, source_url: data.sourceUrl ?? null, file_path: data.filePath ?? null, podcast_episode_id: data.podcastEpisodeId ?? null, lesson_id: data.lessonId ?? null, status: "queued", created_by: context.userId }).select("id").single();
  if (error || !source) throw error ?? new Error("Could not add source");
  await supabaseAdmin.from("mend_source_bodies").insert({ source_id: source.id, org_id: orgId, content: data.content });
  await indexSource(supabaseAdmin, orgId, source.id, data.content);
  return { id: source.id };
});

export const indexAllLessons = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: lessons } = await supabaseAdmin.from("lessons").select("id, title, content, course_id").eq("org_id", orgId).eq("status", "published").not("content", "is", null);
  const mapping = await courseProductMap(supabaseAdmin, orgId);
  let indexed = 0;
  for (const lesson of lessons ?? []) {
    if (!lesson.content?.trim()) continue;
    // Lessons always inherit the product tier of their course; with no linked product only course enrolment unlocks them.
    const tier = { access_tier: "product", product_identifiers: mapping.find((c) => c.courseId === lesson.course_id)?.products.map((p) => p.id) ?? [] };
    const { data: existing } = await supabaseAdmin.from("mend_sources").select("id").eq("lesson_id", lesson.id).maybeSingle();
    if (existing) await supabaseAdmin.from("mend_sources").update(tier).eq("id", existing.id);
    const source = existing ?? (await supabaseAdmin.from("mend_sources").insert({ org_id: orgId, source_type: "lesson", audience: "general", ...tier, title: lesson.title, lesson_id: lesson.id, status: "queued", created_by: context.userId }).select("id").single()).data;
    if (!source) continue;
    await supabaseAdmin.from("mend_source_bodies").upsert({ source_id: source.id, org_id: orgId, content: lesson.content });
    await indexSource(supabaseAdmin, orgId, source.id, lesson.content);
    indexed++;
  }
  return { indexed, courses: mapping };
});

async function courseProductMap(admin: any, orgId: string) {
  const [courses, links, products] = await Promise.all([
    admin.from("courses").select("id, title").eq("org_id", orgId).order("position"),
    admin.from("product_courses").select("course_id, product_id"),
    admin.from("products").select("id, slug, name, includes_all_courses").eq("org_id", orgId),
  ]);
  return ((courses.data ?? []) as { id: string; title: string }[]).map((c) => ({
    courseId: c.id, title: c.title,
    products: ((products.data ?? []) as any[]).filter((p) => p.includes_all_courses || (links.data ?? []).some((l: any) => l.course_id === c.id && l.product_id === p.id)).map((p) => ({ id: p.slug as string, name: p.name as string })),
  }));
}

export const getCourseProductMap = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return courseProductMap(supabaseAdmin, orgId);
});

export const setMendSourceTier = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200), ...tierInput }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const productIdentifiers = await checkTier(supabaseAdmin, orgId, data.accessTier, data.productIdentifiers);
  const { data: before } = await supabaseAdmin.from("mend_sources").select("id, access_tier, product_identifiers, lesson_id").eq("org_id", orgId).in("id", data.ids);
  if (data.accessTier !== "product" && (before ?? []).some((s) => s.lesson_id)) throw new Error("Lessons always follow their program; deselect lesson sources");
  const { error } = await supabaseAdmin.from("mend_sources").update({ access_tier: data.accessTier, product_identifiers: productIdentifiers, updated_at: new Date().toISOString() }).eq("org_id", orgId).in("id", data.ids);
  if (error) throw error;
  const { audit } = await import("@/lib/security.server");
  for (const s of before ?? []) {
    if (s.access_tier === data.accessTier && JSON.stringify(s.product_identifiers) === JSON.stringify(productIdentifiers)) continue;
    await audit(supabaseAdmin, { actorId: context.userId, action: "guide.source_tier_change", recordType: "mend_sources", recordId: s.id, meta: { from: s.access_tier, to: data.accessTier, from_products: s.product_identifiers, to_products: productIdentifiers } });
  }
  return { updated: before?.length ?? 0 };
});

export const reindexMendSource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: body } = await supabaseAdmin.from("mend_source_bodies").select("content").eq("source_id", data.id).eq("org_id", orgId).single();
  if (!body) throw new Error("Source text not found");
  await indexSource(supabaseAdmin, orgId, data.id, body.content);
  return { ok: true };
});

export const deleteMendSource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: source } = await supabaseAdmin.from("mend_sources").select("file_path,file_bucket").eq("id", data.id).eq("org_id", orgId).single();
  await supabaseAdmin.from("mend_sources").delete().eq("id", data.id).eq("org_id", orgId);
  if (source?.file_path) await supabaseAdmin.storage.from(source.file_bucket).remove([source.file_path]);
  return { ok: true };
});

export const addMendFileSource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ title: z.string().min(1).max(200), replaceId: z.string().uuid().optional(), filename: z.string().min(1).max(250), mime: z.string().max(120), base64: z.string().max(36_000_000), audience: audience.default("general"), ...tierInput }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const bytes = Uint8Array.from(Buffer.from(data.base64, "base64"));
  if (bytes.byteLength > 25 * 1024 * 1024) throw new Error("File must be 25 MB or smaller");
  const extension = data.filename.split(".").pop()?.toLowerCase() ?? "";
  const { unsupportedReason, MEDIA_EXTENSIONS } = await import("./processing");
  const reason = unsupportedReason(data.filename);
  if (reason) throw new Error(reason);
  const { extractGuideText } = await import("@/lib/mend/extract.server");
  const content = data.replaceId ? await extractGuideText(bytes, extension) : "";
  if (data.replaceId && content.replace(/\s/g, "").length < 20) throw new Error("No readable text found. Use bulk import to keep the file for OCR or transcription.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `${orgId}/${crypto.randomUUID()}-${data.filename.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
  const stored = await supabaseAdmin.storage.from("knowledge-files").upload(path, bytes, { contentType: data.mime || "application/octet-stream" });
  if (stored.error) throw stored.error;
  const productIdentifiers = await checkTier(supabaseAdmin, orgId, data.accessTier, data.productIdentifiers);
  const values = { org_id: orgId, source_type: "file", audience: data.audience, ...(data.replaceId ? {} : { access_tier: data.accessTier, product_identifiers: productIdentifiers }), title: data.title, file_path: path, file_bucket: "knowledge-files", file_size: bytes.byteLength, file_mime: data.mime, original_filename: data.filename, status: "queued", created_by: context.userId };
  const { data: previous } = data.replaceId ? await supabaseAdmin.from("mend_sources").select("file_path, file_bucket").eq("id", data.replaceId).eq("org_id", orgId).eq("source_type", "file").single() : { data: null };
  if (data.replaceId && !previous) { await supabaseAdmin.storage.from("knowledge-files").remove([path]); throw new Error("File source not found"); }
  const result = data.replaceId ? await supabaseAdmin.from("mend_sources").update(values).eq("id", data.replaceId).eq("org_id", orgId).select("id").single() : await supabaseAdmin.from("mend_sources").insert({ ...values, display_title: data.filename.replace(/\.[^.]+$/, ""), members_can_open: !MEDIA_EXTENSIONS.includes(extension) }).select("id").single();
  const { data: source, error } = result;
  if (error || !source) { await supabaseAdmin.storage.from("knowledge-files").remove([path]); throw error ?? new Error("Could not add file"); }
  if (!data.replaceId) return { id: source.id };
  await supabaseAdmin.from("mend_source_bodies").upsert({ source_id: source.id, org_id: orgId, content });
  await indexSource(supabaseAdmin, orgId, source.id, content);
  if (previous?.file_path) await supabaseAdmin.storage.from(previous.file_bucket).remove([previous.file_path]);
  return { id: source.id };
});

async function indexSource(admin: any, orgId: string, sourceId: string, content: string) {
  const { indexSource: run } = await import("@/lib/mend/index.server");
  return run(admin, orgId, sourceId, content);
}

export const refreshProgramsSource = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { rebuildProgramsSource } = await import("@/lib/mend/programs.server");
  await rebuildProgramsSource(supabaseAdmin, orgId, true);
  return { ok: true };
});

export const recordMendConsent = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: settings } = await context.supabase.from("mend_settings").select("privacy_version").eq("org_id", org.id).single();
  const { error } = await context.supabase.from("mend_consents").insert({ org_id: org.id, user_id: context.userId, version: settings?.privacy_version ?? 1 });
  if (error && error.code !== "23505") throw error;
  return { ok: true };
});

export const saveMendFileSettings = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid(), displayTitle: z.string().trim().min(1).max(200), membersCanOpen: z.boolean() }).parse(v)).handler(async ({ data, context }) => {
 const orgId = await adminContext(context);
 const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
 const { error } = await supabaseAdmin.from("mend_sources").update({ display_title: data.displayTitle, members_can_open: data.membersCanOpen }).eq("id", data.id).eq("org_id", orgId).eq("source_type", "file");
 if(error) throw error; return { ok:true };
});
export const openMendFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
 const { authorizeGuideFile } = await import("./files.server");
 return authorizeGuideFile(context.supabase, context.userId, data.id);
});

const bulkFile = z.object({ path: z.string().min(3).max(400), filename: z.string().min(1).max(250), mime: z.string().max(120), size: z.number().int().positive().max(200 * 1024 * 1024), hash: z.string().regex(/^[a-f0-9]{64}$/) });

/** Checks which hashes already exist, so the browser can skip duplicates before uploading. */
export const checkMendDuplicates = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(100) }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (!data.hashes.length) return { existing: [] as { hash: string; title: string }[] };
  const { data: rows } = await supabaseAdmin.from("mend_sources").select("file_hash, display_title, title").eq("org_id", orgId).in("file_hash", data.hashes);
  return { existing: (rows ?? []).map((r: any) => ({ hash: r.file_hash as string, title: (r.display_title || r.title) as string })) };
});

/** Registers an already-uploaded file as a queued source (server-side queue). */
export const queueMendFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => bulkFile.extend({ audience: audience.default("general"), ...tierInput }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const ext = data.filename.split(".").pop()?.toLowerCase() ?? "";
  const { unsupportedReason, MEDIA_EXTENSIONS } = await import("./processing");
  const reason = unsupportedReason(data.filename);
  if (reason) throw new Error(reason);
  if (!data.path.startsWith(`${orgId}/`) || data.path.includes("..")) throw new Error("Invalid file path");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: dup } = await supabaseAdmin.from("mend_sources").select("id, display_title, title").eq("org_id", orgId).eq("file_hash", data.hash).maybeSingle();
  if (dup) { await supabaseAdmin.storage.from("knowledge-files").remove([data.path]); return { id: dup.id as string, duplicate: true, title: (dup.display_title || dup.title) as string }; }
  const productIdentifiers = await checkTier(supabaseAdmin, orgId, data.accessTier, data.productIdentifiers);
  const title = data.filename.replace(/\.[^.]+$/, "");
  const { data: row, error } = await supabaseAdmin.from("mend_sources").insert({ org_id: orgId, source_type: "file", audience: data.audience, access_tier: data.accessTier, product_identifiers: productIdentifiers, title, display_title: title, original_filename: data.filename, file_path: data.path, file_bucket: "knowledge-files", file_size: data.size, file_mime: data.mime, file_hash: data.hash, members_can_open: !MEDIA_EXTENSIONS.includes(ext), status: "queued", created_by: context.userId }).select("id").single();
  if (error || !row) throw error ?? new Error("Could not queue file");
  return { id: row.id as string, duplicate: false };
});

/** Extracts and indexes one queued file source. */
export const processMendFile = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid(), retry: z.boolean().default(false) }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { processGuideFile } = await import("@/lib/mend/extract.server");
  return processGuideFile(supabaseAdmin, orgId, data.id, data.retry);
});

/** Runs the next small batch of OCR pages for a scanned PDF source; call again until done. */
export const runMendOcr = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ data, context }) => {
  const orgId = await adminContext(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { runOcrBatch } = await import("@/lib/mend/ocr.server");
  return runOcrBatch(supabaseAdmin, orgId, data.id);
});
