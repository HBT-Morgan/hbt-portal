// Lesson "Written content" is stored as sanitized HTML with a small allowlist.
// Older lessons were plain text; plainToHtml converts them losslessly.

export const ALLOWED_TAGS = ["p", "h2", "h3", "strong", "em", "ul", "ol", "li", "a", "blockquote", "br", "img", "figure", "figcaption"] as const;
const ALLOWED = new Set<string>(ALLOWED_TAGS);
// Word/Docs equivalents that we keep by renaming.
const RENAME: Record<string, string> = { b: "strong", i: "em", h1: "h2", h4: "h3", h5: "h3", h6: "h3", div: "p" };
// Elements whose contents must be dropped entirely.
const DROP = new Set(["script", "style", "iframe", "object", "embed", "head", "title", "meta", "link", "svg", "math", "template", "noscript", "form", "input", "button", "select", "textarea"]);

export function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function looksLikeHtml(s: string) {
  return /<(p|h2|h3|ul|ol|blockquote|strong|em|a|br|figure|img)\b/i.test(s);
}

// Lesson images are stored as `hbt-file:<lesson-files path>` and turned into
// short-lived signed URLs only at render time. Any other image source is dropped.
export const FILE_TOKEN = "hbt-file:";
const SAFE_PATH = /^[\w-]+(\/[\w.-]+)+$/;
/** Our storage path for an <img src>: accepts a token or one of our signed URLs; null for anything else. */
export function storagePathFromSrc(src: string | null | undefined): string | null {
  const v = (src ?? "").trim();
  let path: string | null = null;
  if (v.startsWith(FILE_TOKEN)) path = v.slice(FILE_TOKEN.length);
  else {
    const m = v.match(/^https:\/\/[^/]+\/storage\/v1\/object\/sign\/lesson-files\/([^?#]+)\?token=/);
    if (m) { try { path = decodeURIComponent(m[1]!); } catch { path = null; } }
  }
  if (!path || path.includes("..") || !SAFE_PATH.test(path)) return null;
  return path;
}
/** Every stored image path in sanitized lesson HTML. */
export function lessonImagePaths(html: string): string[] {
  return [...new Set([...html.matchAll(/src="hbt-file:([^"]+)"/g)].map((m) => m[1]!))];
}
/** Swap stored image tokens for signed URLs (missing ones are removed). */
export function withSignedImages(html: string, urls: Record<string, string | null>) {
  return html.replace(/<img([^>]*?)src="hbt-file:([^"]+)"([^>]*)>/g, (_all, a: string, path: string, b: string) => {
    const u = urls[path];
    return u ? `<img${a}src="${escapeHtml(u)}"${b} loading="lazy" decoding="async">` : "";
  });
}

/** Plain text → paragraphs (blank line splits paragraphs, single newline → <br>). */
export function plainToHtml(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function safeHref(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^(https?:|mailto:|tel:)/i.test(v)) return v;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) return `https://${v}`;
  return null;
}

/** Allowlist sanitizer. Requires a DOM (browser); returns "" when none is available. */
export function sanitizeLessonHtml(input: string, doc?: Document): string {
  const parserDoc = doc ?? (typeof DOMParser !== "undefined" ? new DOMParser().parseFromString("<body></body>", "text/html") : null);
  if (!parserDoc) return "";
  const src = parserDoc.createElement("div");
  src.innerHTML = input;
  const out = parserDoc.createElement("div");

  const walk = (from: Node, to: Node) => {
    from.childNodes.forEach((n) => {
      if (n.nodeType === 3) { to.appendChild(parserDoc.createTextNode(n.textContent ?? "")); return; }
      if (n.nodeType !== 1) return;
      const el = n as Element;
      let tag = el.tagName.toLowerCase();
      if (DROP.has(tag)) return;
      tag = RENAME[tag] ?? tag;
      // Google Docs wraps bold as <span style="font-weight:700">
      const style = el.getAttribute("style") ?? "";
      if (tag === "span" && /font-weight:\s*(bold|[6-9]00)/i.test(style)) tag = "strong";
      else if (tag === "span" && /font-style:\s*italic/i.test(style)) tag = "em";
      if (!ALLOWED.has(tag)) { walk(el, to); return; } // unwrap, keep text
      if (tag === "img") { const img = cleanImg(el, parserDoc); if (img) to.appendChild(img); return; }
      if (tag === "figure") {
        const img = el.querySelector("img");
        const clean = img ? cleanImg(img, parserDoc) : null;
        if (!clean) { el.querySelectorAll("figcaption").forEach((c) => walk(c, to)); return; }
        const fig = parserDoc.createElement("figure");
        fig.appendChild(clean);
        const cap = (el.querySelector("figcaption")?.textContent ?? "").trim();
        if (cap) { const fc = parserDoc.createElement("figcaption"); fc.textContent = cap; fig.appendChild(fc); }
        to.appendChild(fig);
        return;
      }
      if (tag === "figcaption") { walk(el, to); return; }
      if (tag === "a") {
        const href = safeHref(el.getAttribute("href"));
        if (!href) { walk(el, to); return; }
        const a = parserDoc.createElement("a");
        a.setAttribute("href", href);
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
        walk(el, a);
        to.appendChild(a);
        return;
      }
      const clean = parserDoc.createElement(tag);
      walk(el, clean);
      to.appendChild(clean);
    });
  };
  walk(src, out);
  return out.innerHTML;
}

function cleanImg(el: Element, d: Document): HTMLImageElement | null {
  const path = storagePathFromSrc(el.getAttribute("src"));
  if (!path) return null;
  const img = d.createElement("img");
  img.setAttribute("src", FILE_TOKEN + path);
  img.setAttribute("alt", (el.getAttribute("alt") ?? "").slice(0, 300));
  for (const k of ["width", "height"]) { const v = el.getAttribute(k); if (v && /^\d{1,5}$/.test(v)) img.setAttribute(k, v); }
  return img;
}

/** Content ready for the editor or the member page (legacy plain text converted). */
export function lessonHtml(content: string | null | undefined, doc?: Document) {
  const c = content ?? "";
  if (!c.trim()) return "";
  return sanitizeLessonHtml(looksLikeHtml(c) ? c : plainToHtml(c), doc);
}

/** Default name for a link resource: its hostname. */
export function linkResourceName(name: string, url: string) {
  if (name.trim()) return name.trim();
  try { return new URL(safeHref(url) ?? url).hostname.replace(/^www\./, ""); } catch { return url; }
}

// Preview drafts travel between tabs through localStorage (same browser only).
export const previewKey = (lessonId: string) => `hbt-lesson-preview:${lessonId}`;
export type LessonPreviewDraft = { title: string; content: string; video_type: string; video_url: string | null; audio_path?: string | null; thumbnail_path?: string | null };
