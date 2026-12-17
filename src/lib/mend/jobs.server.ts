import { generateEmbeddings, transcribeAudio, GatewayError } from "@lovable.dev/ai-gateway";
import { EMBED_BATCH_SIZE, MEDIA_EXTENSIONS, fileExtension, guideChunks, processingIsStale } from "./processing";
import { extractGuideText } from "./extract.server";

export async function recoverStaleFiles(admin: any, orgId: string) {
  const cutoff = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: stalled, error } = await admin.from("mend_sources").select("id").eq("org_id", orgId).eq("source_type", "file").eq("status", "processing").lt("updated_at", cutoff).limit(100);
  if (error) throw error;
  for (const source of stalled ?? []) {
    const { data: job, error: jobError } = await admin.from("mend_file_jobs").select("stage,lease_until,updated_at,attempts").eq("source_id", source.id).maybeSingle();
    if (jobError) throw jobError;
    if (job?.lease_until && Date.parse(job.lease_until) > Date.now()) continue;
    if (job?.stage === "paused" || job?.stage === "failed") continue;
    // A killed inference may already be billed. Never silently replay an uncertain segment.
    const uncertain = job?.lease_until && (job.stage === "transcribe" || job.stage === "embed");
    const repeated = (job?.attempts ?? 0) >= 2;
    const message = uncertain ? "Processing stopped before the AI result was saved. Review the AI activity, then Retry to resume from the last saved checkpoint." : repeated ? "This document stopped repeatedly before text could be saved. Try splitting it into smaller documents, then Retry." : "Processing stopped for over 10 minutes. Resuming from the last saved checkpoint.";
    const r = await admin.from("mend_sources").update({ status: uncertain || repeated ? "failed" : "queued", error: message, updated_at: new Date().toISOString() }).eq("id", source.id).eq("status", "processing").lt("updated_at", cutoff);
    if (r.error) throw r.error;
    if (job) await admin.from("mend_file_jobs").update({ ...(uncertain ? { stage: "paused" } : repeated ? { stage: "failed" } : {}), attempts: (job.attempts ?? 0) + 1, lease_until: null, lease_token: null, error: message }).eq("source_id", source.id).lt("updated_at", cutoff);
  }
  return stalled?.length ?? 0;
}

export async function processFileBatch(admin: any, orgId: string, sourceId: string, retry = false) {
  const { data: source, error: sourceError } = await admin.from("mend_sources").select("*").eq("id", sourceId).eq("org_id", orgId).eq("source_type", "file").single();
  if (sourceError || !source?.file_path) throw new Error("File source not found");
  if (source.status === "indexed") return { done: true, status: "indexed", chunks: source.chunk_count };
  const { data: queue, error: queueError } = await admin.from("mend_settings").select("file_queue_paused,file_queue_pause_reason").eq("org_id", orgId).single();
  if (queueError) throw queueError;
  if (queue?.file_queue_paused) {
    if (!retry) return { done: true, status: "failed", error: queue.file_queue_pause_reason ?? "Uploads are paused. Resolve AI access, then Retry an upload." };
    const cleared = await admin.from("mend_settings").update({ file_queue_paused: false, file_queue_pause_reason: null }).eq("org_id", orgId);
    if (cleared.error) throw cleared.error;
  }
  const extension = fileExtension(source.original_filename || source.file_path), media = MEDIA_EXTENSIONS.includes(extension);
  let { data: job, error: jobError } = await admin.from("mend_file_jobs").select("*").eq("source_id", sourceId).maybeSingle();
  if (jobError) throw jobError;
  if (!job) {
    const { error } = await admin.from("mend_file_jobs").upsert({ source_id: sourceId, org_id: orgId, stage: media ? "transcribe" : "extract" }, { onConflict: "source_id", ignoreDuplicates: true });
    if (error) throw error;
    job = (await admin.from("mend_file_jobs").select("*").eq("source_id", sourceId).single()).data;
  }
  if (!job) throw new Error("Could not start processing");
  if (job.stage === "failed" || job.stage === "paused") {
    if (!retry) return { done: true, status: "failed", error: job.error };
    const { data: body } = await admin.from("mend_source_bodies").select("source_id").eq("source_id", sourceId).maybeSingle();
    const stage = media && job.seconds_done < job.seconds_total || media && !job.seconds_total ? "transcribe" : body ? "embed" : "extract";
    const r = await admin.from("mend_file_jobs").update({ stage, lease_until: null, lease_token: null, error: null }).eq("source_id", sourceId);
    if (r.error) throw r.error;
  } else if (job.lease_until && processingIsStale(job.updated_at)) {
    await recoverStaleFiles(admin, orgId);
    return { done: false, status: "processing", note: "Recovering the last checkpoint" };
  }
  const token = crypto.randomUUID();
  const claim = await admin.rpc("claim_mend_file_job", { _source: sourceId, _org: orgId, _token: token });
  if (claim.error) throw claim.error;
  job = claim.data?.[0];
  if (!job) return { done: false, busy: true, status: "processing" };
  const saveJob = async (values: Record<string, unknown>) => {
    const { error } = await admin.from("mend_file_jobs").update({ ...values, updated_at: new Date().toISOString(), lease_until: null, lease_token: null }).eq("source_id", sourceId).eq("org_id", orgId).eq("lease_token", token);
    if (error) throw error;
  };
  const saveSource = async (values: Record<string, unknown>) => {
    const { error } = await admin.from("mend_sources").update({ ...values, updated_at: new Date().toISOString() }).eq("id", sourceId).eq("org_id", orgId).neq("status", "indexed");
    if (error) throw error;
  };
  try {
    await saveSource({ status: "processing", error: null });
    if (job.stage === "extract") {
      const { data: existing, error } = await admin.from("mend_source_bodies").select("content").eq("source_id", sourceId).eq("org_id", orgId).maybeSingle();
      if (error) throw error;
      let content = existing?.content ?? "";
      if (!content.trim()) {
        const dl = await admin.storage.from(source.file_bucket).download(source.file_path);
        if (dl.error || !dl.data) throw new Error("Could not read the uploaded file");
        content = await extractGuideText(new Uint8Array(await dl.data.arrayBuffer()), extension);
        const stored = await admin.from("mend_source_bodies").upsert({ source_id: sourceId, org_id: orgId, content });
        if (stored.error) throw stored.error;
      }
      if (content.replace(/\s/g, "").length < 20) {
        const message = extension === "pdf" ? "Needs text (scanned PDF): no selectable text was found." : "Needs text: no usable text was found in this file.";
        await saveSource({ status: "needs_text", error: message }); await saveJob({ stage: "failed", error: message });
        return { done: true, status: "needs_text", error: message };
      }
      const total = guideChunks(content).length;
      await saveJob({ stage: "embed", chunks_total: total });
      return { done: false, status: "processing", chunks: job.chunks_done, total, note: `Text extracted, indexing ${job.chunks_done} of ${total} chunks` };
    }
    if (job.stage === "transcribe") {
      const { data: link, error } = await admin.storage.from(source.file_bucket).createSignedUrl(source.file_path, 600);
      if (error || !link) throw new Error("Could not read the private recording");
      const { readAudioSegment } = await import("./media.server");
      const segment = await readAudioSegment(link.signedUrl, source.file_size, job.seconds_done);
      const result = await transcribeAudio({ model: "openai/gpt-transcribe", file: segment.file }, { metadata: { source_id: sourceId, segment_start: String(job.seconds_done) } });
      const text = typeof result === "string" ? result : result.text ?? "";
      const committed = await admin.rpc("commit_mend_transcript_batch", { _source: sourceId, _org: orgId, _token: token, _end: segment.end, _total: segment.total, _text: text });
      if (committed.error || !committed.data) throw committed.error ?? new Error("The processing checkpoint changed. Resume the upload.");
      return { done: false, status: "processing", seconds: segment.end, duration: segment.total, note: `Transcribed ${Math.round(segment.end)} of ${Math.round(segment.total)} seconds` };
    }
    if (job.stage === "embed") {
      const { data: body, error } = await admin.from("mend_source_bodies").select("content").eq("source_id", sourceId).eq("org_id", orgId).single();
      if (error || !body) throw new Error("Source text not found");
      const rows = guideChunks(body.content), batch = rows.slice(job.chunks_done, job.chunks_done + EMBED_BATCH_SIZE);
      if (!batch.length) throw new Error("No readable text was recovered. Try a transcript or text copy.");
      const result = await generateEmbeddings({ model: "google/gemini-embedding-2", input: batch }, { metadata: { source_id: sourceId, chunk_start: String(job.chunks_done) } });
      const vectors = [...result.data].sort((a, b) => a.index - b.index);
      if (vectors.length !== batch.length) throw new Error("The AI returned an incomplete indexing batch. Retry this source.");
      const payload = batch.map((content, i) => {
        const vector = vectors[i]?.embedding;
        if (!Array.isArray(vector) || vector.length !== 3072) throw new Error("The AI returned an invalid search vector.");
        return { index: job.chunks_done + i, content, embedding: JSON.stringify(vector), tokens: Math.ceil(content.length / 4) };
      });
      const committed = await admin.rpc("commit_mend_embedding_batch", { _source: sourceId, _org: orgId, _token: token, _start: job.chunks_done, _total: rows.length, _rows: payload });
      if (committed.error || !committed.data) throw committed.error ?? new Error("The indexing checkpoint changed. Resume the upload.");
      const done = job.chunks_done + batch.length;
      return { done: done === rows.length, status: done === rows.length ? "indexed" : "processing", chunks: done, total: rows.length, note: `Indexing ${done} of ${rows.length} chunks` };
    }
    throw new Error("This upload needs to be retried.");
  } catch (e) {
    let message = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String(e.message) : "Processing failed. Retry this upload.";
    let paused = false;
    if (e instanceof GatewayError) {
      paused = e.httpStatus === 402 || e.httpStatus === 403 || e.httpStatus === 429 || e.outcome === "unknown";
      message = e.httpStatus === 402 ? "Processing paused: add AI credits, then Retry." : e.httpStatus === 403 ? `Processing paused: AI access was denied. ${message}` : e.httpStatus === 429 ? "Processing paused: the AI is busy. Wait before retrying." : e.outcome === "unknown" ? "The AI result could not be confirmed. Review AI activity before retrying from the saved checkpoint." : message;
    }
    if (/memory limit|out of memory|array buffer allocation/i.test(message)) message = "This file is too large to read. Try compressing it or splitting it.";
    if (e instanceof GatewayError && (e.httpStatus === 402 || e.httpStatus === 403 || e.httpStatus === 429)) {
      const stopped = await admin.from("mend_settings").update({ file_queue_paused: true, file_queue_pause_reason: message.slice(0, 500) }).eq("org_id", orgId);
      if (stopped.error) console.error("Could not persist Guide queue pause", stopped.error.message);
    }
    console.error("Guide file batch failed", { sourceId, stage: job.stage, error: message, ...(e instanceof GatewayError ? { ids: e.ids, code: e.code } : {}) });
    await saveJob({ stage: paused ? "paused" : "failed", error: message.slice(0, 500), ...(e instanceof GatewayError ? { request_ids: e.ids ?? null } : {}) });
    await saveSource({ status: "failed", error: message.slice(0, 500) });
    return { done: true, status: "failed", error: message };
  }
}

/** Bounded scheduler invocation; leases and atomic checkpoints handle overlapping browser/scheduler runs. */
export async function processPendingFiles(admin: any, orgId: string) {
  await recoverStaleFiles(admin, orgId);
  const { data: queue, error: queueError } = await admin.from("mend_settings").select("file_queue_paused").eq("org_id", orgId).single();
  if (queueError) throw queueError;
  if (queue?.file_queue_paused) return { processed: 0, paused: true };
  const { data: sources, error } = await admin.from("mend_sources").select("id").eq("org_id", orgId).eq("source_type", "file").in("status", ["queued", "processing"]).order("updated_at").limit(3);
  if (error) throw error;
  let processed = 0;
  for (const source of sources ?? []) {
    // At most six batches per source, eighteen calls per invocation, no recursion.
    for (let n = 0; n < 6; n++) {
      const r = await processFileBatch(admin, orgId, source.id);
      processed++;
      if (r.done || "busy" in r && r.busy || "seconds" in r) break;
    }
  }
  return { processed };
}