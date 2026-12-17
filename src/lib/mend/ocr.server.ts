// OCR for scanned Guide PDFs: a few pages per call, progress stored on the source row,
// single-flight via ocr_lease_until. Pages are split with pdf-lib and read by a Gemini vision model.
import { generateChatCompletion, GatewayError } from "@lovable.dev/ai-gateway";

export const OCR_MODEL = "google/gemini-3.8-flash" as const;
export const OCR_PAGES_PER_CALL = 3;
/** Above this size the edge worker cannot hold the PDF in memory. */
export const PDF_MAX_IN_MEMORY = 60 * 1024 * 1024;
export const TOO_LARGE_MESSAGE = "This PDF is too large to read. Try compressing it or splitting it.";

const PROMPT = "Transcribe all readable text on this scanned page exactly, in reading order. Plain text only. No commentary. Skip page headers/footers that are only page numbers. If the page has no text, reply with nothing.";

export async function runOcrBatch(admin: any, orgId: string, sourceId: string) {
  const now = new Date();
  const { data: s } = await admin.from("mend_sources").select("id, file_path, file_bucket, file_size, original_filename, status, ocr_pages_total, ocr_pages_done, ocr_ai_pages, ocr_lease_until").eq("id", sourceId).eq("org_id", orgId).eq("source_type", "file").single();
  if (!s?.file_path) throw new Error("File source not found");
  if (!String(s.original_filename || s.file_path).toLowerCase().endsWith(".pdf")) throw new Error("OCR is only for PDFs");
  if (s.status === "indexed") return { done: true, page: s.ocr_pages_done, total: s.ocr_pages_total };
  if ((s.file_size ?? 0) > PDF_MAX_IN_MEMORY) { await admin.from("mend_sources").update({ error: TOO_LARGE_MESSAGE }).eq("id", sourceId); throw new Error(TOO_LARGE_MESSAGE); }
  // Take the lease (expires so a crashed run can be resumed).
  const lease = new Date(now.getTime() + 3 * 60_000).toISOString();
  const { data: got } = await admin.from("mend_sources").update({ ocr_lease_until: lease, status: "processing", error: null, updated_at: now.toISOString() })
    .eq("id", sourceId).or(`ocr_lease_until.is.null,ocr_lease_until.lt.${now.toISOString()}`).select("id");
  if (!got?.length) return { done: false, busy: true, page: s.ocr_pages_done, total: s.ocr_pages_total };
  try {
    const dl = await admin.storage.from(s.file_bucket).download(s.file_path);
    if (dl.error || !dl.data) throw new Error("Could not read the uploaded file");
    const { PDFDocument } = await import("pdf-lib");
    const src = await PDFDocument.load(await dl.data.arrayBuffer(), { ignoreEncryption: true });
    const total = src.getPageCount();
    const start = s.ocr_pages_total === total ? s.ocr_pages_done : 0;
    let body = "";
    if (start > 0) body = (await admin.from("mend_source_bodies").select("content").eq("source_id", sourceId).maybeSingle()).data?.content ?? "";
    let page = start, aiPages = s.ocr_ai_pages ?? 0;
    for (; page < Math.min(total, start + OCR_PAGES_PER_CALL); page++) {
      const one = await PDFDocument.create();
      const [p] = await one.copyPages(src, [page]); one.addPage(p);
      const b64 = Buffer.from(await one.save()).toString("base64");
      aiPages++;
      const r = await generateChatCompletion({ model: OCR_MODEL, reasoning_effort: "low", messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: `data:application/pdf;base64,${b64}` } }] }] } as Parameters<typeof generateChatCompletion>[0]);
      const text = String(r.choices?.[0]?.message?.content ?? "").trim();
      if (text) body += `${body ? "\n\n" : ""}${text}`;
      await admin.from("mend_source_bodies").upsert({ source_id: sourceId, org_id: orgId, content: body });
      await admin.from("mend_sources").update({ ocr_pages_total: total, ocr_pages_done: page + 1, ocr_ai_pages: aiPages, updated_at: new Date().toISOString() }).eq("id", sourceId);
    }
    if (page < total) { await admin.from("mend_sources").update({ ocr_lease_until: null }).eq("id", sourceId); return { done: false, page, total }; }
    if (body.replace(/\s/g, "").length < 20) {
      await admin.from("mend_sources").update({ status: "needs_text", ocr_lease_until: null, error: "OCR found no readable text in this PDF." }).eq("id", sourceId);
      return { done: true, page, total, status: "needs_text" };
    }
    const { indexSource } = await import("@/lib/mend/index.server");
    await indexSource(admin, orgId, sourceId, body);
    await admin.from("mend_sources").update({ ocr_used: true, ocr_lease_until: null }).eq("id", sourceId);
    const { data: after } = await admin.from("mend_sources").select("chunk_count").eq("id", sourceId).single();
    return { done: true, page, total, status: "indexed", chunks: after?.chunk_count ?? 0 };
  } catch (e) {
    let message = e instanceof Error ? e.message : "OCR failed";
    if (/memory limit|out of memory|array buffer allocation/i.test(message)) message = TOO_LARGE_MESSAGE;
    else if (e instanceof GatewayError) message = e.httpStatus === 402 ? "OCR paused: AI credits are used up. Add credits, then press Run OCR again." : e.httpStatus === 429 ? "OCR paused: the AI is busy. Press Run OCR again in a minute." : `OCR stopped: ${message}`;
    await admin.from("mend_sources").update({ status: "needs_text", ocr_lease_until: null, error: message.slice(0, 300) }).eq("id", sourceId);
    throw new Error(message);
  }
}
