import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"}, try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://link.msgsndr.com https://*.leadconnectorhq.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.lovable.app https://*.lovable.dev https://vimeo.com https://www.loom.com",
  "frame-src https://html5-player.libsyn.com https://*.libsyn.com https://player.vimeo.com https://www.youtube.com https://www.youtube-nocookie.com https://www.loom.com https://*.leadconnectorhq.com https://link.msgsndr.com https://api.leadconnectorhq.com https://www.google.com https://maps.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
];

/** Security headers for every response. Editor previews keep framing so the builder can show them. */
export function withSecurityHeaders(request: Request, response: Response): Response {
  const url = new URL(request.url);
  const preview = url.hostname === "localhost" || url.hostname.startsWith("id-preview--") || url.hostname.endsWith("-dev.lovable.app") || url.hostname.endsWith(".lovableproject.com");
  const res = new Response(response.body, response);
  const h = res.headers;
  h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  const ancestors = preview ? "frame-ancestors 'self' https://*.lovable.app https://*.lovable.dev https://lovable.dev https://*.lovableproject.com" : "frame-ancestors 'none'";
  if (!preview) h.set("X-Frame-Options", "DENY");
  if ((h.get("content-type") ?? "").includes("text/html")) h.set("Content-Security-Policy", [...CSP, ancestors].join("; "));
  const publicWorkshopRead = request.method === "GET" && /^\/api\/public\/workshops\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.pathname) && response.status === 200 && h.get("content-type")?.includes("application/json") && !!h.get("Access-Control-Allow-Origin") && h.get("Cache-Control") === "public, max-age=240, stale-while-revalidate=60" && !h.has("Set-Cookie");
  if ((url.pathname.startsWith("/_serverFn") || url.pathname.startsWith("/api/")) && !publicWorkshopRead) { h.set("Cache-Control", "no-store"); h.set("Pragma", "no-cache"); }
  if (publicWorkshopRead) h.delete("Pragma");
  return res;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (request.headers.get("x-forwarded-proto") === "http" && url.hostname !== "localhost") {
        url.protocol = "https:";
        return Response.redirect(url.toString(), 308);
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
