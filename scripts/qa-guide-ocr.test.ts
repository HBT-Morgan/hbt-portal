import { describe, expect, it } from "vitest";
import { processGuideFile } from "../src/lib/mend/extract.server";

function fakeAdmin(row: any, updates: any[]) {
  const q: any = { select: () => q, eq: () => q, single: async () => ({ data: row }), update: (v: any) => { updates.push(v); return q; } };
  return { from: () => q, storage: { from: () => ({ download: async () => { throw new Error("must not download"); } }) } };
}
describe("guide large PDFs", () => {
  it("fails a 167 MB PDF with the plain message, without loading it", async () => {
    const updates: any[] = [];
    const r = await processGuideFile(fakeAdmin({ id: "x", file_path: "a/b.pdf", file_bucket: "k", file_size: 167_140_015, original_filename: "big.pdf" }, updates), "org", "x");
    expect(r).toEqual({ status: "failed", error: "This PDF is too large to read. Try compressing it or splitting it." });
  });
});
