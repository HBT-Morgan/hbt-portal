import { describe, expect, it } from "vitest";
import { csvCell, dateState, endDate, formatAllowed, paidVia, slugify } from "../src/lib/workshops";

const d = (o: Record<string, unknown> = {}) => ({ starts_on: "2026-12-04", ends_on: "2026-12-05", status: "open", ...o });
describe("workshop rules", () => {
  it("cancelled and past dates are hidden from members", () => {
    expect(dateState(d({ status: "cancelled" }), "2026-11-01")).toBe("hidden");
    expect(dateState(d(), "2026-12-06")).toBe("hidden");
  });
  it("sold out, not-yet-open and closed registration windows", () => {
    expect(dateState(d({ sold_out: true }), "2026-11-01")).toBe("full");
    expect(dateState(d({ registration_opens_on: "2026-11-10" }), "2026-11-01")).toBe("not_yet");
    expect(dateState(d({ registration_closes_on: "2026-11-20" }), "2026-11-21")).toBe("closed");
    expect(dateState(d({ registration_opens_on: "2026-11-01", registration_closes_on: "2026-11-30" }), "2026-11-15")).toBe("open");
  });
  it("formats respect the workshop and the date", () => {
    expect(formatAllowed("virtual", d(), "in_person")).toBe(false);
    expect(formatAllowed("both", d({ in_person_available: false }), "in_person")).toBe(false);
    expect(formatAllowed("both", d(), "virtual")).toBe(true);
  });
  it("end date follows the day count", () => {
    expect(endDate("2026-11-20", 3)).toBe("2026-11-22");
    expect(endDate("2026-12-04", 2)).toBe("2026-12-05");
    expect(endDate("2026-12-04", 1)).toBe("2026-12-04");
  });
  it("slugs, CSV safety and paid-via labels", () => {
    expect(slugify("Betrayed 3 Hour Workshop!")).toBe("betrayed-3-hour-workshop");
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(paidVia({ purchase_id: "x" }, true)).toBe("Stripe");
    expect(paidVia({ source: "member" }, true)).toBe("Program");
    expect(paidVia({ source: "admin" }, false)).toBe("Added by admin");
  });
});
