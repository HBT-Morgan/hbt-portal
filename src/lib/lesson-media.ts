// Lesson media helpers: upload rules, client-side image processing, signed URLs and thumbnails.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lessonImagePaths, withSignedImages } from "./lesson-content";
import type { Lesson } from "./portal";

export const MAX_UPLOAD_BYTES = 2 * 1024 ** 3; // lesson-files bucket limit
export const MAX_AUDIO_BYTES = 200 * 1024 ** 2;
export const SIGNED_URL_SECONDS = 60 * 60;

export type UploadKind = "video" | "audio" | "image" | "resource";
const RESOURCE_EXT = ["pdf", "docx", "xlsx", "pptx", "zip"];
const AUDIO_EXT = ["mp3", "m4a", "wav"];
const VIDEO_EXT = ["mp4", "mov", "m4v", "webm", "mkv", "avi", "ogv"];
const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "avif", "heic"];
export const ext = (name: string) => (name.split(".").pop() ?? "").toLowerCase();
export const isAudioPath = (p: string | null | undefined) => !!p && AUDIO_EXT.includes(ext(p));
export const RESOURCE_ACCEPT = [...RESOURCE_EXT, ...AUDIO_EXT, ...VIDEO_EXT, ...IMAGE_EXT].map((e) => `.${e}`).join(",");
export const AUDIO_ACCEPT = ".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav";

const mb = (n: number) => `${Math.round(n / 1024 ** 2)} MB`;
/** Returns a plain-language reason the file can't be uploaded, or null when it's fine. */
export function uploadProblem(file: Pick<File, "name" | "size" | "type">, kind: UploadKind): string | null {
  const e = ext(file.name);
  if (kind === "audio") {
    if (!AUDIO_EXT.includes(e)) return `${file.name}: audio must be an MP3, M4A or WAV file.`;
    if (file.size > MAX_AUDIO_BYTES) return `${file.name} is ${mb(file.size)}. Audio clips can be up to 200 MB.`;
    return null;
  }
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name} is larger than 2 GB, the most a single file can be.`;
  if (kind === "video" && !VIDEO_EXT.includes(e)) return `${file.name}: please choose a video file (MP4, MOV, WebM).`;
  if (kind === "image" && !IMAGE_EXT.includes(e) && !file.type.startsWith("image/")) return `${file.name}: please choose an image.`;
  if (kind === "resource" && ![...RESOURCE_EXT, ...AUDIO_EXT, ...VIDEO_EXT, ...IMAGE_EXT].includes(e))
    return `${file.name}: allowed files are PDF, Word, Excel, PowerPoint, ZIP, audio, video and images.`;
  return null;
}

export function contentTypeFor(file: File) {
  if (file.type) return file.type;
  const e = ext(file.name);
  const map: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", mp4: "video/mp4", mov: "video/quicktime", pdf: "application/pdf", zip: "application/zip" };
  return map[e] ?? "application/octet-stream";
}

async function canvasBlob(c: HTMLCanvasElement) {
  const webp = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", 0.85));
  if (webp && webp.type === "image/webp") return { blob: webp, ext: "webp" };
  const jpg = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  if (!jpg) throw new Error("This image couldn't be processed. Try a JPG or PNG.");
  return { blob: jpg, ext: "jpg" };
}

/** Redraws the image on a canvas (which strips EXIF/location data) at most `maxW` wide. */
export async function resizeImage(file: Blob, maxW = 1600) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxW / bmp.width);
  const width = Math.round(bmp.width * scale), height = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  c.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  return { ...(await canvasBlob(c)), width, height };
}

/** Centre-crops to 16:9 and scales to 800x450. */
export async function thumbnailImage(file: Blob) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const target = 16 / 9;
  let sw = bmp.width, sh = bmp.height;
  if (sw / sh > target) sw = Math.round(sh * target); else sh = Math.round(sw / target);
  const c = document.createElement("canvas");
  c.width = 800; c.height = 450;
  c.getContext("2d")!.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, 800, 450);
  bmp.close();
  return canvasBlob(c);
}

export async function signPaths(paths: string[], seconds = SIGNED_URL_SECONDS): Promise<Record<string, string | null>> {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from("lesson-files").createSignedUrls(paths, seconds);
  const out: Record<string, string | null> = {};
  for (const p of paths) out[p] = data?.find((d) => d.path === p)?.signedUrl ?? null;
  return out;
}

/** Lesson HTML with its stored images swapped for signed URLs. */
export async function signLessonHtml(html: string) {
  const paths = lessonImagePaths(html);
  return paths.length ? withSignedImages(html, await signPaths(paths)) : html;
}

/** Platform thumbnail for YouTube/Vimeo/Loom links, when one can be found. */
export function youtubeId(url: string) {
  return url.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|live\/|watch\?v=)|youtu\.be\/)([\w-]{6,})/)?.[1] ?? null;
}
export async function platformThumb(videoType: string, url: string | null): Promise<string | null> {
  if (videoType !== "embed" || !url) return null;
  const yt = youtubeId(url);
  if (yt) return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
  const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1];
  const loom = url.match(/loom\.com\/(?:share|embed)\/([\w-]+)/)?.[1];
  const oembed = vimeo
    ? `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${vimeo}`)}`
    : loom ? `https://www.loom.com/v1/oembed?url=${encodeURIComponent(`https://www.loom.com/share/${loom}`)}` : null;
  if (!oembed) return null;
  try {
    const r = await fetch(oembed);
    if (!r.ok) return null;
    const j = (await r.json()) as { thumbnail_url?: string };
    return j.thumbnail_url?.startsWith("https://") ? j.thumbnail_url : null;
  } catch { return null; }
}

type ThumbLesson = Pick<Lesson, "id" | "thumbnail_path" | "video_type" | "video_url">;
/** Thumbnail URL per lesson id: uploaded thumbnail, else platform thumbnail, else null (navy tile). */
export function useLessonThumbs(lessons: ThumbLesson[]) {
  const key = lessons.map((l) => `${l.id}:${l.thumbnail_path ?? ""}:${l.video_url ?? ""}`).join("|");
  return useQuery({
    queryKey: ["lesson-thumbs", key],
    enabled: lessons.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const signed = await signPaths(lessons.map((l) => l.thumbnail_path).filter(Boolean) as string[]);
      const out: Record<string, string | null> = {};
      await Promise.all(lessons.map(async (l) => {
        out[l.id] = (l.thumbnail_path && signed[l.thumbnail_path]) || (await platformThumb(l.video_type, l.video_url));
      }));
      return out;
    },
  }).data ?? {};
}

export function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
