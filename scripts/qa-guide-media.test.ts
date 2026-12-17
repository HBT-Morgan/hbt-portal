import { describe, expect, it, vi } from "vitest";
import { readAudioSegment, MEDIA_TOO_LARGE } from "../src/lib/mend/media.server";

function wav(seconds: number) {
  const frames = seconds * 16000, a = new ArrayBuffer(44 + frames * 2), v = new DataView(a);
  const text = (offset: number, value: string) => [...value].forEach((ch, i) => v.setUint8(offset + i, ch.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + frames * 2, true); text(8, "WAVE"); text(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, frames * 2, true);
  return a;
}
describe("bounded media reading", () => {
  it("refuses files over 200 MB before downloading", async () => { await expect(readAudioSegment("https://example.invalid", 201 * 1024 * 1024, 0)).rejects.toThrow(MEDIA_TOO_LARGE); });
  it("remuxes the next 90-second WAV segment with range reads only", async () => {
    const a = wav(181), calls: string[] = [];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const range = new Headers(init?.headers).get("Range") ?? ""; calls.push(range);
      const m = /bytes=(\d+)-(\d+)/.exec(range);
      if (!m?.[1] || !m[2]) throw new Error("Expected a byte range");
      return new Response(a.slice(Number(m[1]), Number(m[2]) + 1), { status: 206 });
    });
    try {
      const r = await readAudioSegment("https://example.invalid", a.byteLength, 90);
      expect(r.total).toBe(181); expect(r.end).toBe(180); expect(r.file.type).toBe("audio/wav"); expect(r.file.size).toBeLessThan(3_000_000);
      expect(calls.length).toBeGreaterThan(0); expect(calls.every((r) => r.startsWith("bytes="))).toBe(true);
    } finally { spy.mockRestore(); }
  });
});