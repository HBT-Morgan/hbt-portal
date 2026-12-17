// Resumable (TUS) uploads to the private lesson-files bucket, with pause/resume.
import * as tus from "tus-js-client";
import { supabase } from "@/integrations/supabase/client";

export type ResumableHandle = { pause: () => void; resume: () => void; cancel: () => void; done: Promise<void> };

export function friendlyUploadError(raw: string) {
  const m = raw.toLowerCase();
  if (m.includes("413") || m.includes("too large") || m.includes("maximum size")) return "This file is larger than the 2 GB limit.";
  if (m.includes("row-level security") || m.includes("403") || m.includes("unauthorized")) return "This file type isn't allowed here, or your admin session needs a fresh sign-in.";
  if (m.includes("409") || m.includes("already exists")) return "A file with this name was just uploaded. Try again.";
  if (m.includes("network") || m.includes("failed to fetch") || m.includes("timeout")) return "The connection dropped. Press Resume to carry on from where it stopped.";
  return "The upload stopped unexpectedly. Press Resume to try again.";
}

export function resumableUpload(opts: {
  path: string; file: Blob; contentType: string; bucket?: string;
  onProgress: (fraction: number) => void; onError: (message: string) => void;
}): ResumableHandle {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  let resolve!: () => void, reject!: (e: Error) => void;
  const done = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  const upload = new tus.Upload(opts.file, {
    endpoint: `${url}/storage/v1/upload/resumable`,
    retryDelays: [0, 2000, 5000, 10000],
    chunkSize: 6 * 1024 * 1024, // required by the storage service
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    headers: { apikey: key, "x-upsert": "false" },
    metadata: { bucketName: opts.bucket ?? "lesson-files", objectName: opts.path, contentType: opts.contentType, cacheControl: "3600" },
    // Fresh token on every request so multi-hour uploads keep working.
    onBeforeRequest: async (req) => {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (token) req.setHeader("authorization", `Bearer ${token}`);
    },
    onProgress: (sent, total) => opts.onProgress(total ? sent / total : 0),
    onError: (e) => opts.onError(friendlyUploadError(String((e as Error)?.message ?? e))),
    onSuccess: () => resolve(),
  });
  void upload.findPreviousUploads().then((prev) => {
    if (prev[0]) upload.resumeFromPreviousUpload(prev[0]);
    upload.start();
  });
  return {
    pause: () => void upload.abort(),
    resume: () => upload.start(),
    cancel: () => { void upload.abort(true); reject(new Error("cancelled")); },
    done,
  };
}
