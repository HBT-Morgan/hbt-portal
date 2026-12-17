import { describe, expect, it } from "vitest";
import { linkResourceName, plainToHtml, safeHref } from "../src/lib/lesson-content";
import { toEmbedUrl } from "../src/lib/portal";

describe("lesson content", () => {
  it("converts plain text line breaks to paragraphs without losing text", () => {
    expect(plainToHtml("One\nline two\n\nPara <2> & more")).toBe("<p>One<br>line two</p><p>Para &lt;2&gt; &amp; more</p>");
  });
  it("only allows safe link protocols", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("example.com/x")).toBe("https://example.com/x");
    expect(safeHref("https://a.org")).toBe("https://a.org");
  });
  it("defaults a blank link name to the hostname", () => {
    expect(linkResourceName("", "https://www.healingbrokentrust.com/page")).toBe("healingbrokentrust.com");
    expect(linkResourceName(" Workbook ", "https://x.com")).toBe("Workbook");
  });
});

describe("video embeds", () => {
  it("converts Loom share links", () => {
    expect(toEmbedUrl("https://www.loom.com/share/abc123def?sid=1")).toBe("https://www.loom.com/embed/abc123def");
  });
  it("converts YouTube links", () => {
    expect(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
    expect(toEmbedUrl("https://youtu.be/dQw4w9WgXcQ?si=x")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
    expect(toEmbedUrl("https://youtube.com/shorts/abcDEF12345")).toBe("https://www.youtube.com/embed/abcDEF12345");
  });
  it("converts Vimeo links including private hash", () => {
    expect(toEmbedUrl("https://vimeo.com/123456")).toBe("https://player.vimeo.com/video/123456");
    expect(toEmbedUrl("https://vimeo.com/123456/abcdef")).toBe("https://player.vimeo.com/video/123456?h=abcdef");
  });
});
