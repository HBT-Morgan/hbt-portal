export const GUIDE_UPLOAD_EXTENSIONS = ["pdf", "docx", "txt", "md", "srt", "vtt", "mp3", "m4a", "wav", "mp4", "mov"];
export const MEDIA_EXTENSIONS = ["mp3", "m4a", "wav", "mp4", "mov"];
export const EMBED_BATCH_SIZE = 8;
export const TRANSCRIPT_SECONDS_PER_BATCH = 90;
export const STALE_PROCESSING_MS = 10 * 60_000;
export function fileExtension(filename: string) { return filename.split(".").pop()?.toLowerCase() ?? ""; }
export function unsupportedReason(filename: string) {
  const ext = fileExtension(filename);
  return GUIDE_UPLOAD_EXTENSIONS.includes(ext) ? null : `Unsupported file type: ${filename.includes(".") ? `.${ext}` : "no extension"}`;
}
export function processingIsStale(updatedAt: string, now = Date.now()) { return now - Date.parse(updatedAt) >= STALE_PROCESSING_MS; }
export function guideChunks(text: string) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  if (!text.trim()) return [];
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 680) { out.push(words.slice(i, i + 800).join(" ")); if (i + 800 >= words.length) break; }
  return out;
}