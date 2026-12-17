import { describe, expect, it } from "vitest";
import { absoluteHoursFor, idleMinutesFor } from "../src/lib/security-rules";

const admin = { isAdmin: true, isPartner: false, isMember: true };
const therapist = { isAdmin: false, isPartner: true, isMember: false };
const member = { isAdmin: false, isPartner: false, isMember: true };
describe("session policy", () => {
  it("admins idle after 24 hours", () => expect(idleMinutesFor(admin)).toBe(1440));
  it("therapists idle after 24 hours", () => expect(idleMinutesFor(therapist)).toBe(1440));
  it("members still idle after 30 minutes", () => expect(idleMinutesFor(member)).toBe(30));
  it("staff lifetime is seven days", () => expect(absoluteHoursFor(admin)).toBe(168));
  it("therapist lifetime is seven days", () => expect(absoluteHoursFor(therapist)).toBe(168));
  it("member lifetime stays twelve hours", () => expect(absoluteHoursFor(member)).toBe(12));
  it("shorter configured staff lifetime does not change members", () => {
    const settings = { absolute_session_hours: 12, staff_absolute_session_hours: 24 };
    expect(absoluteHoursFor(admin, settings)).toBe(24);
    expect(absoluteHoursFor(member, settings)).toBe(12);
  });
});