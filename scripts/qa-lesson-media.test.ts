import { describe, expect, it } from "vitest";
import { storagePathFromSrc, withSignedImages, lessonImagePaths } from "../src/lib/lesson-content";
import { uploadProblem, youtubeId, formatTime, MAX_UPLOAD_BYTES } from "../src/lib/lesson-media";

const P = "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/33333333-3333-3333-3333-333333333333/img-1.webp";
describe("lesson media rules", () => {
  it("only keeps images from our private lesson storage", () => {
    expect(storagePathFromSrc(`hbt-file:${P}`)).toBe(P);
    expect(storagePathFromSrc(`https://x.supabase.co/storage/v1/object/sign/lesson-files/${P}?token=abc`)).toBe(P);
    expect(storagePathFromSrc("https://evil.example/cat.jpg")).toBeNull();
    expect(storagePathFromSrc(`https://x.supabase.co/storage/v1/object/sign/other-bucket/${P}?token=abc`)).toBeNull();
    expect(storagePathFromSrc("hbt-file:../../etc/passwd")).toBeNull();
    expect(storagePathFromSrc("data:image/png;base64,AAAA")).toBeNull();
  });
  it("swaps stored image tokens for signed URLs and drops unsigned ones", () => {
    const html = `<figure><img src="hbt-file:${P}" alt="a"></figure><img src="hbt-file:x/y/z.webp" alt="b">`;
    expect(lessonImagePaths(html)).toEqual([P, "x/y/z.webp"]);
    const out = withSignedImages(html, { [P]: "https://s/1?token=t" });
    expect(out).toContain('src="https://s/1?token=t"');
    expect(out).not.toContain("z.webp");
  });
  it("caps audio at 200 MB and everything else at 2 GB", () => {
    expect(uploadProblem({ name: "a.mp3", size: 199 * 1024 ** 2, type: "audio/mpeg" }, "audio")).toBeNull();
    expect(uploadProblem({ name: "a.mp3", size: 201 * 1024 ** 2, type: "audio/mpeg" }, "audio")).toMatch(/200 MB/);
    expect(uploadProblem({ name: "a.ogg", size: 1, type: "audio/ogg" }, "audio")).toMatch(/MP3/);
    expect(uploadProblem({ name: "v.mp4", size: MAX_UPLOAD_BYTES + 1, type: "video/mp4" }, "video")).toMatch(/2 GB/);
    expect(uploadProblem({ name: "v.mp4", size: MAX_UPLOAD_BYTES, type: "video/mp4" }, "video")).toBeNull();
    expect(uploadProblem({ name: "x.exe", size: 1, type: "" }, "resource")).toMatch(/allowed/);
    expect(uploadProblem({ name: "deck.pptx", size: 1, type: "" }, "resource")).toBeNull();
  });
  it("finds YouTube thumbnails and formats durations", () => {
    expect(youtubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(65)).toBe("1:05");
  });
});
