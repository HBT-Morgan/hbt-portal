// Client-safe Healing Guide tier helpers.
export type AccessTier = "public" | "members" | "product";
export type GuideScope = "public" | "member" | "all";
export const DEFAULT_NUDGE_TEMPLATE = "This is covered in depth in {where}.";
export const TIER_LABELS: Record<AccessTier, string> = { public: "Public", members: "All members", product: "Specific programs" };

/** Renders the nudge sentence with {where} turned into a markdown link. */
export function renderNudge(template: string | null | undefined, where: string, href: string) {
  const t = template?.includes("{where}") ? template : DEFAULT_NUDGE_TEMPLATE;
  return t.replace("{where}", `[${where.replace(/[[\]]/g, "")}](${href})`);
}
