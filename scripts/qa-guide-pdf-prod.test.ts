// Runs against the PRODUCTION server bundle (dist/server). Build first: `bunx vite build`.
// Guards the "No such module _libs/pdf.worker.mjs" regression: PDF text must extract
// with no worker file, and the result must split into index chunks.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { jsPDF } from "jspdf";
import { chunks } from "../src/lib/mend/index.server";

const dir = "dist/server/_ssr";
const file = readdirSync(dir).find((f) => f.startsWith("extract.server-"));

describe.skipIf(!file)("Healing Guide PDF extraction (production bundle)", () => {
  it("bundle never references a pdf.js worker module", () => {
    expect(readFileSync(`${dir}/${file}`, "utf8")).not.toMatch(/pdf\.worker/);
  });
  it("extracts text from a small text PDF and creates chunks", async () => {
    const mod = await import(`../${dir}/${file}`);
    const doc = new jsPDF(); doc.text("Rebuilding trust starts with honest daily check-ins between partners.", 10, 20);
    const text: string = await mod.extractGuideText(new Uint8Array(doc.output("arraybuffer")), "pdf");
    expect(text).toContain("honest daily check-ins");
    expect(chunks(text).length).toBeGreaterThanOrEqual(1);
  });
  it("returns no text for an image-only PDF (marked Needs text, not an error)", async () => {
    const mod = await import(`../${dir}/${file}`);
    const doc = new jsPDF(); doc.rect(10, 10, 50, 50, "F");
    const text: string = await mod.extractGuideText(new Uint8Array(doc.output("arraybuffer")), "pdf");
    expect(text.replace(/\s/g, "").length).toBeLessThan(20);
  });
});
