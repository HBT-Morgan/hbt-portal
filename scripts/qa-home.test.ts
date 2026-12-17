import { describe, expect, it } from "vitest";
import { creditsHint, creditsWord, homeCountdown, initialOf, memberState, upcomingEvents } from "../src/lib/home";

describe("member home", () => {
  it("any owned program makes the member enrolled; none is new", () => {
    expect(memberState(0)).toBe("new");
    expect(memberState(1)).toBe("enrolled");
  });
  it("countdown uses days, hours, then minutes", () => {
    expect(homeCountdown((2 * 24 * 60 + 3 * 60 + 12) * 60e3)).toBe("2d 3h 12m");
    expect(homeCountdown((3 * 60 + 12) * 60e3)).toBe("3h 12m");
    expect(homeCountdown(12 * 60e3)).toBe("12 min");
  });
  it("1 credit is singular, others plural; zero credits gets the licensed-therapist hint", () => {
    expect(creditsWord(1)).toBe("session");
    expect(creditsWord(0)).toBe("sessions");
    expect(creditsHint(0)).toBe("Private sessions with an HBT therapist.");
  });
  it("initial comes from the first name", () => expect(initialOf("jane")).toBe("J"));
  it("next group is the soonest future-dated event", () => {
    const now = Date.parse("2026-10-23T00:00:00Z");
    const ev = (id: string, d: string | null) => ({ id, title: id, next_starts_at: d, schedule_text: null, format: null });
    const list = upcomingEvents([ev("undated", null), ev("past", "2026-10-01T00:00:00Z"), ev("later", "2026-11-05T00:00:00Z"), ev("soon", "2026-10-29T00:00:00Z")], now);
    expect(list.map((e) => e.id).slice(0, 2)).toEqual(["soon", "later"]);
  });
});

import { sessionsWith } from "@/lib/credits";
describe("session labels", () => {
  it("shows therapist and length together", () => {
    expect(sessionsWith(2, "Brad", 90)).toBe("2 sessions with Brad (90 min each)");
    expect(sessionsWith(1, "Stephanie", 60)).toBe("1 session with Stephanie (60 min)");
  });
});
