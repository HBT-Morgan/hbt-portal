import { describe, expect, it } from "vitest";
import { adminDateStatus, dateState, effectiveRegistrationClose, registrationCloseLabel, registrationRuleNote, workshopToday } from "../src/lib/workshops";

const today = workshopToday();
function date(offset: number, close: string | null = null) {
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() + offset);
  const starts_on = start.toISOString().slice(0, 10);
  start.setUTCDate(start.getUTCDate() + 2);
  return { starts_on, ends_on: start.toISOString().slice(0, 10), status: "open", timezone: "America/Chicago", registration_closes_on: close };
}

describe("workshop local registration cutoff", () => {
  it("excludes a workshop that started yesterday even while it continues", () => {
    expect(dateState(date(-1), today)).toBe("hidden");
  });
  it("excludes a workshop starting today even with a later override", () => {
    expect(dateState(date(0, date(5).starts_on), today)).toBe("hidden");
  });
  it("shows tomorrow's workshop as closed", () => {
    expect(dateState(date(1), today)).toBe("closed");
  });
  it("keeps two-days-away registration open for the whole last registration day", () => {
    expect(effectiveRegistrationClose(date(2))).toBe(today);
    expect(dateState(date(2), today)).toBe("open");
  });
  it("keeps later dates open", () => {
    expect(dateState(date(3), today)).toBe("open");
  });
  it("lets an explicit last registration day override the default", () => {
    expect(dateState(date(1, today), today)).toBe("open");
    expect(effectiveRegistrationClose(date(1, today))).toBe(today);
  });
  it("respects an earlier explicit close", () => {
    expect(dateState(date(3, date(-1).starts_on), today)).toBe("closed");
  });
  it("defaults to Chicago and changes the local day at midnight, not UTC midnight", () => {
    expect(workshopToday(null, new Date("2026-12-10T05:59:59Z"))).toBe("2026-12-09");
    expect(workshopToday(null, new Date("2026-12-10T06:00:00Z"))).toBe("2026-12-10");
    expect(dateState({ ...date(2), starts_on: "2026-12-11" }, workshopToday(null, new Date("2026-12-10T05:59:59Z")))).toBe("open");
    expect(dateState({ ...date(2), starts_on: "2026-12-11" }, workshopToday(null, new Date("2026-12-10T06:00:00Z")))).toBe("closed");
  });
  it("uses the workshop timezone rather than the member timezone", () => {
    expect(workshopToday("America/Los_Angeles", new Date("2026-12-10T07:00:00Z"))).toBe("2026-12-09");
    expect(workshopToday("America/New_York", new Date("2026-12-10T07:00:00Z"))).toBe("2026-12-10");
  });
});

describe("workshop admin registration copy", () => {
  it("shows the default close as open until, in workshop time", () => {
    expect(registrationCloseLabel({ starts_on: "2026-12-11", registration_closes_on: null, timezone: "America/Chicago" }))
      .toBe("Registration open until Wed, Dec 9, 11:59 PM CT (default)");
  });
  it("marks an overridden close as custom", () => {
    expect(registrationCloseLabel({ starts_on: "2026-12-11", registration_closes_on: "2026-12-07", timezone: "America/Chicago" }))
      .toBe("Registration open until Mon, Dec 7, 11:59 PM CT (custom)");
  });
  it("states the rule above the dates list", () => {
    expect(registrationRuleNote("America/Chicago")).toBe(`Registration closes automatically at 11:59 PM CT two days before each workshop starts. The day before, the date shows as "Registration closed". Once it starts, it's removed from the website and portal. Override a date's close time below if needed.`);
  });
  it("badges each date against the rule", () => {
    expect(adminDateStatus(date(2), today).label).toBe("Open");
    expect(adminDateStatus(date(1), today).label).toBe("Closed (day before)");
    expect(adminDateStatus(date(0), today).label).toBe("Started");
    expect(adminDateStatus(date(-1), today).label).toBe("Started");
    expect(adminDateStatus(date(-3), today).label).toBe("Past");
    expect(adminDateStatus(date(3, date(-1).starts_on), today).label).toBe("Closed");
    expect(adminDateStatus({ ...date(3), registration_opens_on: date(1).starts_on }, today).label).toBe("Opens soon");
    expect(adminDateStatus({ ...date(3), status: "cancelled" }, today).label).toBe("Cancelled");
  });
});