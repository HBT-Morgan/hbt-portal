import { describe, expect, it, vi } from "vitest";
import { formatUsPhone, normalizeUsPhone, phonePromptState } from "../src/lib/phone";
import { jobsToStart } from "../src/lib/uploads/tray";
import { guideFailing } from "../src/lib/guide/health";
import { guideFailureReason } from "../src/lib/guide/health.server";
import { upsertGhlContact } from "../src/lib/ghl/service.server";
import { validateIntake } from "../src/lib/free-tools/validation";

describe("required US phone", () => {
  it("normalizes 10 digits and 1+10 digits to +1", () => {
    expect(normalizeUsPhone("(312) 555-0142")).toBe("+13125550142");
    expect(normalizeUsPhone("1 312 555 0142")).toBe("+13125550142");
    expect(normalizeUsPhone("+1 312-555-0142")).toBe("+13125550142");
  });
  it("rejects blank, short and non-US numbers", () => {
    for (const v of ["", "555-0142", "44 20 7946 0958", "012 555 0142"]) expect(normalizeUsPhone(v)).toBeNull();
  });
  it("formats stored numbers", () => expect(formatUsPhone("+13125550142")).toBe("(312) 555-0142"));
  it("prompt can be skipped twice, then is required", () => {
    expect(phonePromptState({ phone: null, phone_prompt_skips: 0 })).toBe("skippable");
    expect(phonePromptState({ phone: null, phone_prompt_skips: 1 })).toBe("skippable");
    expect(phonePromptState({ phone: null, phone_prompt_skips: 2 })).toBe("required");
    expect(phonePromptState({ phone: "+13125550142", phone_prompt_skips: 2 })).toBe("none");
  });
  const intake = { form_type: "template", lead_magnet: "first-steps", first_name: "A", last_name: "B", full_name: "A B", email: "qa-x@hbt.example", source: "free-tools", page_url: "https://heal.healingbrokentrust.com/x", submitted_at: new Date().toISOString() };
  it("Free Tools intake requires a phone and stores it as +1", () => {
    expect(() => validateIntake({ ...intake })).toThrow();
    expect(() => validateIntake({ ...intake, phone: "" })).toThrow();
    expect(validateIntake({ ...intake, phone: "312 555 0142" }).phone).toBe("+13125550142");
  });
});

describe("upload tray scheduling", () => {
  it("runs at most three uploads at once, the rest wait in order", () => {
    const jobs = ["a", "b", "c", "d", "e"].map((id) => ({ id, status: "queued" as const }));
    expect(jobsToStart(jobs)).toEqual(["a", "b", "c"]);
    expect(jobsToStart([{ id: "a", status: "uploading" }, { id: "b", status: "paused" }, { id: "c", status: "queued" }, { id: "d", status: "queued" }])).toEqual(["c"]);
    expect(jobsToStart([{ id: "a", status: "error" }, { id: "b", status: "queued" }])).toEqual(["b"]);
  });
});

describe("Healing Guide health", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  it("is failing when the last failure is newer than the last success", () => {
    expect(guideFailing({ guide_failure_at: "2026-12-01T11:00:00Z", guide_ok_at: "2026-12-01T10:00:00Z" }, now)).toBe(true);
    expect(guideFailing({ guide_failure_at: "2026-12-01T11:00:00Z", guide_ok_at: "2026-12-01T11:30:00Z" }, now)).toBe(false);
    expect(guideFailing({ guide_failure_at: "2026-11-29T11:00:00Z", guide_ok_at: null }, now)).toBe(false);
  });
  it("names credit and rate-limit outages", () => {
    expect(guideFailureReason(Object.assign(new Error("Payment required"), { status: 402 }))).toMatch(/credits/i);
    expect(guideFailureReason(Object.assign(new Error("slow down"), { status: 429 }))).toMatch(/429/);
  });
});

describe("GHL contact upsert", () => {
  function mock(over: Partial<Record<string, unknown>> = {}) {
    return { findContactByEmail: vi.fn(async () => null), findContactByPhone: vi.fn(async () => null), createContact: vi.fn(async () => ({ id: "new" })), updateContact: vi.fn(async () => ({})), ...over } as never;
  }
  const c = { email: "a@x.com", firstName: "A", lastName: "B", phone: "+13125550142" };
  it("matches by email first and updates name/phone", async () => {
    const g = mock({ findContactByEmail: vi.fn(async () => ({ id: "e1" })) });
    expect((await upsertGhlContact(g, c)).id).toBe("e1");
    expect((g as { updateContact: ReturnType<typeof vi.fn> }).updateContact).toHaveBeenCalledWith("e1", expect.objectContaining({ phone: "+13125550142", firstName: "A" }));
  });
  it("falls back to phone and never replaces another email", async () => {
    const g = mock({ findContactByPhone: vi.fn(async () => ({ id: "p1", email: "other@x.com" })) });
    expect((await upsertGhlContact(g, c)).id).toBe("p1");
    expect((g as { updateContact: ReturnType<typeof vi.fn> }).updateContact).toHaveBeenCalledWith("p1", expect.objectContaining({ email: null }));
  });
  it("creates when nothing matches", async () => {
    const g = mock();
    expect((await upsertGhlContact(g, c)).id).toBe("new");
  });
});
