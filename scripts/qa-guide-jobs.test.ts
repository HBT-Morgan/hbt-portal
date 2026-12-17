import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { supabaseAdmin as admin } from "../src/integrations/supabase/client.server";
import { processFileBatch, recoverStaleFiles } from "../src/lib/mend/jobs.server";
import { extractGuideText } from "../src/lib/mend/extract.server";
import { GUIDE_UPLOAD_EXTENSIONS, unsupportedReason, processingIsStale, guideChunks } from "../src/lib/mend/processing";
import { PaymentRequiredError, PermissionDeniedError, RateLimitError, NetworkError } from "@lovable.dev/ai-gateway";
import { createClient } from "@supabase/supabase-js";

const ai = vi.hoisted(() => ({ embed: vi.fn(), transcribe: vi.fn() }));
vi.mock("@lovable.dev/ai-gateway", async (original) => ({ ...await original<typeof import("@lovable.dev/ai-gateway")>(), generateEmbeddings: ai.embed, transcribeAudio: ai.transcribe }));
vi.mock("../src/lib/mend/media.server", () => ({ readAudioSegment: async (_url: string, _size: number, start: number) => ({ file: new Blob(["synthetic"], { type: "audio/wav" }), end: Math.min(180, start + 90), total: 180 }) }));
let org = "";
let queueBefore: { file_queue_paused: boolean; file_queue_pause_reason: string | null } | null = null;
const ids: string[] = [];
beforeAll(async () => {
  const { data, error } = await admin.from("organizations").select("id").eq("slug", "healing-broken-trust").single();
  if (error || !data) throw error ?? new Error("HBT unavailable"); org = data.id;
  queueBefore = (await admin.from("mend_settings").select("file_queue_paused,file_queue_pause_reason").eq("org_id", org).single()).data;
});
afterEach(async () => {
  if (ids.length) { const r = await admin.from("mend_sources").delete().in("id", ids.splice(0)); if (r.error) throw r.error; }
  if (queueBefore) { const r = await admin.from("mend_settings").update(queueBefore).eq("org_id", org); if (r.error) throw r.error; }
  ai.embed.mockReset(); ai.transcribe.mockReset();
});
async function source(content: string, filename = "qa.docx") {
  const { data, error } = await admin.from("mend_sources").insert({ org_id: org, title: `QA guide jobs ${crypto.randomUUID()}`, source_type: "file", audience: "general", status: "queued", file_path: `${org}/qa-never-downloaded.${filename.split(".").pop()}`, original_filename: filename, file_bucket: "knowledge-files", members_can_open: false, file_size: 100 }).select("id").single();
  if (error || !data) throw error ?? new Error("Fixture unavailable"); ids.push(data.id);
  if (content) { const r = await admin.from("mend_source_bodies").insert({ source_id: data.id, org_id: org, content }); if (r.error) throw r.error; }
  return data.id;
}
function embeddings() { ai.embed.mockImplementation(async ({ input }: { input: string[] }) => ({ data: input.map((_text, index) => ({ index, embedding: Array.from({ length: 3072 }, (_, i) => i === 0 ? 1 : 0) })) })); }
describe("Guide file rules", () => {
  it("accepts all five requested media extensions", () => { for (const ext of ["mp3", "m4a", "wav", "mp4", "mov"]) expect(GUIDE_UPLOAD_EXTENSIONS).toContain(ext); });
  it("gives an exact unsupported-file reason", () => { expect(unsupportedReason("recording.xyz")).toBe("Unsupported file type: .xyz"); });
  it("recovers at the ten-minute boundary, not before", () => { const t = Date.parse("2026-11-21T00:38:00Z"); expect(processingIsStale(new Date(t).toISOString(), t + 599_999)).toBe(false); expect(processingIsStale(new Date(t).toISOString(), t + 600_000)).toBe(true); });
  it("extracts DOCX text, not field instructions, deleted text, or image bytes", async () => {
    const bytes = zipSync({ "word/document.xml": strToU8('<w:document><w:p><w:t>Hello &amp; trust</w:t><w:instrText>DO NOT INDEX</w:instrText><w:del><w:t>DELETED</w:t></w:del></w:p><w:p><w:t>Safe text</w:t></w:p></w:document>'), "word/media/a.png": new Uint8Array(2_000_000) });
    expect(await extractGuideText(bytes, "docx")).toBe("Hello & trust\n\nSafe text");
  });
});
describe("private resumable Guide jobs", () => {
  it.each([
    new PaymentRequiredError("Not enough credits", { httpStatus: 402 }),
    new PermissionDeniedError("Denied", { httpStatus: 403 }),
    new RateLimitError("Busy", { httpStatus: 429 }),
    new NetworkError("Unknown result", { outcome: "unknown" }),
  ])("pauses final AI failures instead of replaying from any entry point", async (failure) => {
    const id = await source("Approved private HBT text to test pausing.");
    await processFileBatch(admin, org, id);
    ai.embed.mockRejectedValue(failure);
    expect((await processFileBatch(admin, org, id)).status).toBe("failed");
    expect((await admin.from("mend_file_jobs").select("stage").eq("source_id", id).single()).data?.stage).toBe("paused");
    await processFileBatch(admin, org, id); expect(ai.embed).toHaveBeenCalledTimes(1);
  });
  it("signed-out callers cannot read jobs or acquire their locks", async () => {
    const url = process.env["SUPABASE_URL"], key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) throw new Error("QA client config unavailable");
    const client = createClient(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); h.delete("Authorization"); h.set("apikey", key); return fetch(input, { ...init, headers: h }); } } });
    const id = await source("Private content to test job isolation.");
    const seeded = await admin.from("mend_file_jobs").insert({ source_id: id, org_id: org });
    if (seeded.error) throw seeded.error;
    expect((await client.from("mend_file_jobs").select("*").eq("source_id", id)).data ?? []).toHaveLength(0);
    expect((await client.rpc("claim_mend_file_job", { _source: id, _org: org, _token: crypto.randomUUID() })).error).toBeTruthy();
  });
  it("saves at most 8 chunks per call and resumes without duplicates", async () => {
    embeddings(); const content = Array.from({ length: 11_680 }, (_, i) => `word${i}`).join(" "), id = await source(content);
    const total = guideChunks(content).length; expect(total).toBe(17);
    expect((await processFileBatch(admin, org, id)).status).toBe("processing");
    const a = await processFileBatch(admin, org, id); expect("chunks" in a && a.chunks).toBe(8);
    const b = await processFileBatch(admin, org, id); expect("chunks" in b && b.chunks).toBe(16);
    const c = await processFileBatch(admin, org, id); expect(c.status).toBe("indexed");
    const rows = await admin.from("mend_chunks").select("chunk_index").eq("source_id", id); expect(rows.data?.length).toBe(17); expect(new Set(rows.data?.map((r) => r.chunk_index)).size).toBe(17);
    const before = (await admin.from("mend_sources").select("updated_at").eq("id", id).single()).data?.updated_at;
    await processFileBatch(admin, org, id, true); expect(ai.embed).toHaveBeenCalledTimes(3);
    expect((await admin.from("mend_sources").select("updated_at").eq("id", id).single()).data?.updated_at).toBe(before);
  });
  it("only one caller can acquire a source lease", async () => {
    const id = await source("Private testing content for a source.");
    await admin.from("mend_file_jobs").insert({ source_id: id, org_id: org, stage: "embed" });
    const r = await Promise.all([crypto.randomUUID(), crypto.randomUUID()].map((_token) => admin.rpc("claim_mend_file_job", { _source: id, _org: org, _token })));
    expect(r.reduce((n, v) => n + (v.data?.length ?? 0), 0)).toBe(1);
  });
  it("stale extraction resumes, stale uncertain transcription pauses", async () => {
    const t = new Date(Date.now() - 601_000).toISOString(), first = await source(""), second = await source("", "qa.mp3");
    await admin.from("mend_sources").update({ status: "processing", updated_at: t }).in("id", [first, second]);
    await admin.from("mend_file_jobs").insert({ source_id: second, org_id: org, stage: "transcribe", lease_until: t, updated_at: t });
    await recoverStaleFiles(admin, org);
    expect((await admin.from("mend_sources").select("status").eq("id", first).single()).data?.status).toBe("queued");
    expect((await processFileBatch(admin, org, second)).status).toBe("failed"); expect(ai.transcribe).not.toHaveBeenCalled();
  });
  it("real extraction errors clear processing and are readable", async () => {
    const id = await source(""); const r = await processFileBatch(admin, org, id);
    expect(r.status).toBe("failed"); expect("error" in r && r.error).toBe("Could not read the uploaded file");
    expect((await admin.from("mend_sources").select("status").eq("id", id).single()).data?.status).toBe("failed");
  });
  it("repeated extraction stalls fail instead of looping forever", async () => {
    const id = await source(""), old = new Date(Date.now() - 601_000).toISOString();
    await admin.from("mend_file_jobs").insert({ source_id: id, org_id: org, stage: "extract", attempts: 2, updated_at: old, lease_until: old });
    await admin.from("mend_sources").update({ status: "processing", updated_at: old }).eq("id", id);
    await recoverStaleFiles(admin, org);
    expect((await admin.from("mend_file_jobs").select("stage").eq("source_id", id).single()).data?.stage).toBe("failed");
    expect((await admin.from("mend_sources").select("status").eq("id", id).single()).data?.status).toBe("failed");
  });
  it("transcribes 90 seconds per call, commits progress and keeps originals closed", async () => {
    const id = await source("", "qa.mp3");
    const spy = vi.spyOn(admin.storage, "from").mockReturnValue({ createSignedUrl: async () => ({ data: { signedUrl: "https://example.invalid/private" }, error: null }) } as ReturnType<typeof admin.storage.from>);
    ai.transcribe.mockResolvedValue({ text: "A recovered private transcript about trust." }); embeddings();
    try {
      await processFileBatch(admin, org, id); const r = await processFileBatch(admin, org, id); expect("seconds" in r && r.seconds).toBe(180);
      const j = (await admin.from("mend_file_jobs").select("seconds_done,ai_seconds,stage").eq("source_id", id).single()).data;
      expect(j?.seconds_done).toBe(180); expect(j?.ai_seconds).toBe(180); expect(j?.stage).toBe("embed");
      expect((await processFileBatch(admin, org, id)).status).toBe("indexed");
      expect((await admin.from("mend_sources").select("members_can_open").eq("id", id).single()).data?.members_can_open).toBe(false);
    } finally { spy.mockRestore(); }
  });
});