// Healing Guide audience tiers: who may retrieve which knowledge, and the upsell nudge for paid content.
// Filtering happens in SQL before similarity ranking (match_mend_chunks_scoped); locked matches return ids/scores only.
import { renderNudge, type GuideScope } from "@/lib/mend/tiers";

export type ScopeContext = { scope: GuideScope; owned: string[]; uid: string | null; canNudge: boolean };

/** previewAs is honoured for admins only: "public" | "member" | "product:<identifier>". */
export async function resolveScope(admin: any, orgId: string, userId: string, isAdmin: boolean, previewAs?: string | null): Promise<ScopeContext> {
  if (isAdmin && previewAs) {
    if (previewAs === "public") return { scope: "public", owned: [], uid: null, canNudge: false };
    if (previewAs === "member") return { scope: "member", owned: [], uid: null, canNudge: true };
    if (previewAs.startsWith("product:")) return { scope: "member", owned: [previewAs.slice(8)], uid: null, canNudge: true };
  }
  if (isAdmin) return { scope: "all", owned: [], uid: userId, canNudge: false };
  const { data } = await admin.rpc("mend_owned_products", { _uid: userId, _org: orgId });
  return { scope: "member", owned: (data as string[] | null) ?? [], uid: userId, canNudge: true };
}

export async function matchScoped(admin: any, orgId: string, vector: number[], ctx: Pick<ScopeContext, "scope" | "owned" | "uid">, count = 8) {
  return admin.rpc("match_mend_chunks_scoped", { _org: orgId, _embedding: JSON.stringify(vector), _count: count, _scope: ctx.scope, _owned: ctx.owned, _uid: ctx.uid });
}

export const NUDGE_THRESHOLD = 0.42;

/** One calm line pointing to paid content the member does not own. Never includes that content. */
export async function findNudge(admin: any, orgId: string, vector: number[], ctx: ScopeContext): Promise<{ text: string; href: string; sourceId: string } | null> {
  if (!ctx.canNudge || ctx.scope !== "member") return null;
  const { data: settings } = await admin.from("mend_settings").select("suggest_paid_lessons, nudge_template").eq("org_id", orgId).maybeSingle();
  if (settings && settings.suggest_paid_lessons === false) return null;
  const { data: locked } = await admin.rpc("match_mend_locked_sources", { _org: orgId, _embedding: JSON.stringify(vector), _owned: ctx.owned, _uid: ctx.uid });
  const top = ((locked ?? []) as { source_id: string; similarity: number }[]).find((r) => r.similarity >= NUDGE_THRESHOLD);
  if (!top) return null;
  const { data: source } = await admin.from("mend_sources").select("id, title, display_title, lesson_id, product_identifiers").eq("id", top.source_id).eq("org_id", orgId).single();
  if (!source) return null;
  let where = "", href = "/home";
  if (source.lesson_id) {
    const { data: lesson } = await admin.from("lessons").select("title, courses(title, slug)").eq("id", source.lesson_id).maybeSingle();
    const course = lesson?.courses as { title?: string; slug?: string } | null;
    if (!lesson || !course?.title) return null;
    where = `${course.title}: ${lesson.title}`;
    href = course.slug ? `/masterclass/${course.slug}` : "/masterclass";
  } else {
    const ids: string[] = (source.product_identifiers ?? []).filter((id: string) => !ctx.owned.includes(id));
    if (ids.includes("workshop")) { where = "the Live Couples Workshop"; href = "/workshop"; }
    else {
      const { data: product } = ids.length ? await admin.from("products").select("name").eq("org_id", orgId).in("status", ["live", "hidden"]).in("slug", ids).limit(1).maybeSingle() : { data: null };
      if (!product?.name) return null;
      where = `${product.name}: ${source.display_title || source.title}`;
    }
  }
  return { text: renderNudge(settings?.nudge_template, where, href), href, sourceId: source.id };
}
