// Server-side text extraction for Healing Guide files. Uses unpdf's serverless
// pdf.js build (no worker file), which runs inside the production edge worker.
import { GUIDE_UPLOAD_EXTENSIONS } from "./processing";
export const GUIDE_FILE_TYPES = GUIDE_UPLOAD_EXTENSIONS;

export async function extractGuideText(bytes: Uint8Array, extension: string): Promise<string> {
  let content = "";
  if (extension === "docx") {
    // Extract only document.xml, never images, styles or Mammoth's enormous object tree.
    const { unzipSync, strFromU8 } = await import("fflate");
    const entries = unzipSync(bytes, { filter: (entry) => {
      if (entry.name !== "word/document.xml") return false;
      if (entry.originalSize > 32 * 1024 * 1024) throw new Error("This document is too large to read. Try splitting it into smaller documents.");
      return true;
    } });
    const xml = entries["word/document.xml"];
    if (!xml) throw new Error("Could not read this DOCX. Try saving a fresh DOCX or TXT copy.");
    const textParts: string[] = [];
    const document = strFromU8(xml).replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
    for (const token of document.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>|<\/w:p>/g)) textParts.push(token[1] ?? (token[0] === "</w:p>" ? "\n\n" : " "));
    content = textParts.join("").replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (entity) => {
      const named: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
      if (named[entity]) return named[entity] ?? entity;
      const code = entity.startsWith("&#x") ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
  } else if (extension === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    content = String(text ?? "");
  } else content = new TextDecoder().decode(bytes);
  return content.replace(/^WEBVTT.*$/im, "").replace(/^\d+\s*$/gm, "").replace(/\d{2}:\d{2}(?::\d{2})?[,.]\d{3}\s+-->.*$/gm, "").replace(/[ \t]+\n/g, "\n").trim();
}

/** Downloads, extracts and indexes a queued file source; never throws for scanned PDFs. */
export async function processGuideFile(admin: any, orgId: string, sourceId: string, retry = false) {
  const { data: s } = await admin.from("mend_sources").select("id, file_path, file_bucket, file_size, original_filename, title, status, chunk_count").eq("id", sourceId).eq("org_id", orgId).eq("source_type", "file").single();
  if (!s?.file_path) throw new Error("File source not found");
  if (s.status === "indexed") return { status: "indexed", chunks: s.chunk_count ?? 0, done: true };
  const { PDF_MAX_IN_MEMORY, TOO_LARGE_MESSAGE } = await import("@/lib/mend/ocr.server");
  const isPdf = String(s.original_filename || s.file_path).toLowerCase().endsWith(".pdf");
  if (isPdf && (s.file_size ?? 0) > PDF_MAX_IN_MEMORY) {
    await admin.from("mend_sources").update({ status: "failed", error: TOO_LARGE_MESSAGE, updated_at: new Date().toISOString() }).eq("id", sourceId);
    return { status: "failed" as const, error: TOO_LARGE_MESSAGE };
  }
  const { processFileBatch } = await import("./jobs.server");
  return processFileBatch(admin, orgId, sourceId, retry);
}
