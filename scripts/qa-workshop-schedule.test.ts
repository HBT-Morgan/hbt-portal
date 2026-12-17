import { describe, expect, it } from "vitest";
import { daysLabel, daySpan, hoursLabel } from "../src/lib/workshop";

describe("workshop schedule per date", () => {
  it("Nov 20-22 2026 is a 3 day workshop", () => {
    expect(daysLabel({ starts_on: "2026-11-20", ends_on: "2026-11-22", days: 3 })).toBe("3 days");
  });
  it("December 2026 dates are 2 days, Friday to Saturday, 9 AM to 6 PM Central", () => {
    const d = { starts_on: "2026-12-11", ends_on: "2026-12-12", days: 2, start_time: "09:00:00", end_time: "18:00:00", timezone: "America/Chicago" };
    expect(daysLabel(d)).toBe("2 days");
    expect(daySpan(d)).toBe("Friday–Saturday");
    expect(hoursLabel(d)).toBe("9:00 AM–6:00 PM CST");
  });
});
