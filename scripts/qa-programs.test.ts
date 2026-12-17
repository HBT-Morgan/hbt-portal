import { describe, expect, it } from "vitest";
import { includedBullets, parseDollars, programPlans, resolveNested, showsOnCards, wouldCycle } from "../src/lib/programs";

const base = { courses: [], allCourses: false, groups: [], workshops: [], collections: [], podcast: false, credits: 0, nested: [] };

describe("program rules", () => {
  it("prices are entered in dollars and stored in cents", () => {
    expect(parseDollars("2,497")).toBe(249700);
    expect(parseDollars("")).toBeNull();
    expect(Number.isNaN(parseDollars("0"))).toBe(true);
  });
  it("payment plans need a full price and list per-payment amounts", () => {
    expect(programPlans({ price_cents: null, pay2_cents: 130000, pay3_cents: null })).toEqual([]);
    expect(programPlans({ price_cents: 249700, pay2_cents: 130000, pay3_cents: 90000 }).map((p) => [p.key, p.total])).toEqual([["full", 249700], ["pay2", 260000], ["pay3", 270000]]);
  });
  it("session-credit product and non-live programs never show on Home cards", () => {
    expect(showsOnCards({ slug: "therapy-session", status: "live" })).toBe(false);
    expect(showsOnCards({ slug: "couple-program", status: "draft" })).toBe(false);
    expect(showsOnCards({ slug: "couple-program", status: "live" })).toBe(true);
  });
  it("bullets come from inclusions unless overridden", () => {
    expect(includedBullets({ ...base, courses: ["Betrayed MasterClass"], credits: 2, nested: ["Starter"] })).toEqual(["Everything in Starter", "Betrayed MasterClass", "2 one-on-one sessions"]);
    expect(includedBullets({ ...base, credits: 2 }, ["Custom"])).toEqual(["Custom"]);
  });
  it("nested bundles resolve recursively and reject cycles", () => {
    const edges = [{ product_id: "a", included_product_id: "b" }, { product_id: "b", included_product_id: "c" }];
    expect(resolveNested("a", edges).sort()).toEqual(["b", "c"]);
    expect(wouldCycle("c", "a", edges)).toBe(true);
    expect(wouldCycle("a", "c", edges)).toBe(false);
    expect(resolveNested("a", [...edges, { product_id: "c", included_product_id: "a" }]).sort()).toEqual(["b", "c"]);
  });
});
