// Programs are the catalog source of truth (stored in `products`). Pure helpers shared by UI, server and QA.
export type ProgramStatus = "draft" | "live" | "hidden" | "archived";
export type Audience = "couples" | "individual" | "both";
export type CtaType = "stripe" | "discovery" | "both";
export type Attendance = "either" | "in_person" | "virtual";

export const SESSION_PRODUCT_SLUG = "therapy-session";
export const AUDIENCE_LABEL: Record<Audience, string> = { couples: "Couples", individual: "Individual", both: "Both" };
export const AUDIENCE_EYEBROW: Record<Audience, string> = { couples: "For couples", individual: "For individuals", both: "For couples and individuals" };
export const STATUS_LABEL: Record<ProgramStatus, string> = { draft: "Draft", live: "Live", hidden: "Hidden", archived: "Archived" };

export const slugifyProgram = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export const formatDollars = (cents: number | null | undefined) =>
  cents == null ? "" : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** Dollars text → cents; empty → null; invalid/zero/negative → NaN. */
export function parseDollars(v: string): number | null {
  const t = v.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : NaN;
}

/** Card visibility: only live programs, never the session-credit product. */
export const showsOnCards = (p: { slug: string; status: string }) => p.status === "live" && p.slug !== SESSION_PRODUCT_SLUG;

export type ProgramPlanKey = "full" | "pay2" | "pay3";
export function programPlans(p: { price_cents: number | null; pay2_cents: number | null; pay3_cents: number | null }) {
  const out: { key: ProgramPlanKey; label: string; installments: number; amount: number; total: number }[] = [];
  if (!p.price_cents) return out;
  out.push({ key: "full", label: "Pay in full", installments: 1, amount: p.price_cents, total: p.price_cents });
  if (p.pay2_cents) out.push({ key: "pay2", label: "2 payments", installments: 2, amount: p.pay2_cents, total: p.pay2_cents * 2 });
  if (p.pay3_cents) out.push({ key: "pay3", label: "3 payments", installments: 3, amount: p.pay3_cents, total: p.pay3_cents * 3 });
  return out;
}

export type Inclusions = {
  courses: string[]; allCourses: boolean; groups: string[]; workshops: { title: string; attendance: Attendance; date: string | null }[];
  collections: string[]; podcast: boolean; credits: number; creditsWith?: string | null; typed?: string[]; nested: string[];
};

/** "What's included" bullets generated from inclusions (overrides win when set). */
export function includedBullets(i: Inclusions, overrides?: string[] | null) {
  const o = (overrides ?? []).map((s) => s.trim()).filter(Boolean);
  if (o.length) return o;
  const out: string[] = [];
  for (const n of i.nested) out.push(`Everything in ${n}`);
  if (i.allCourses) out.push("All MasterClasses");
  for (const c of i.courses) out.push(c);
  for (const g of i.groups) out.push(g);
  for (const w of i.workshops) out.push(`${w.title}${w.attendance === "in_person" ? " (in person)" : w.attendance === "virtual" ? " (virtual)" : ""}${w.date ? `, ${w.date}` : ""}`);
  if (i.credits > 0) out.push(`${i.credits} one-on-one session${i.credits === 1 ? "" : "s"}${i.creditsWith ? ` with ${i.creditsWith}` : ""}`);
  for (const t of i.typed ?? []) out.push(t);
  for (const c of i.collections) out.push(c);
  if (i.podcast) out.push("Podcast Library");
  return out;
}

/** Every program reachable from `root` through nested includes (excluding root). Cycle-safe. */
export function resolveNested(root: string, edges: { product_id: string; included_product_id: string }[]) {
  const seen = new Set<string>([root]);
  const out: string[] = [];
  const stack = [root];
  while (stack.length) {
    const id = stack.pop()!;
    for (const e of edges) if (e.product_id === id && !seen.has(e.included_product_id)) { seen.add(e.included_product_id); out.push(e.included_product_id); stack.push(e.included_product_id); }
  }
  return out;
}

/** True when adding parent → child would create a cycle. */
export const wouldCycle = (parent: string, child: string, edges: { product_id: string; included_product_id: string }[]) =>
  parent === child || resolveNested(child, edges).includes(parent);
