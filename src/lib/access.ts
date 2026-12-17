import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { showsOnCards, SESSION_PRODUCT_SLUG } from "@/lib/programs";

export type Product = Database["public"]["Tables"]["products"]["Row"];

/** Programs table (`products`) is the catalog; the session-credit product is not a program. */
export const isProgram = (p: Pick<Product, "slug">) => p.slug !== SESSION_PRODUCT_SLUG;

/**
 * What the signed-in member owns. UI convenience only, 
 * the database (RLS + has_*_access functions) is the real gate.
 */
export function useMemberAccess(orgId: string, userId: string) {
  return useQuery({
    queryKey: ["member-access", orgId, userId],
    queryFn: async () => {
      const [ents, enrol, pc, pcol, pev, products, courseRows, pin] = await Promise.all([
        supabase.from("member_entitlements").select("product_id, granted_via").eq("org_id", orgId).eq("user_id", userId).eq("status", "active"),
        supabase.from("course_enrollments").select("course_id").eq("org_id", orgId).eq("user_id", userId).eq("access_status", "active"),
        supabase.from("product_courses").select("product_id, course_id").eq("org_id", orgId),
        supabase.from("product_collections").select("product_id, collection_id").eq("org_id", orgId),
        supabase.from("product_events").select("product_id, event_id").eq("org_id", orgId),
        supabase.from("products").select("*").eq("org_id", orgId).order("position"),
        supabase.from("courses").select("id").eq("org_id", orgId),
        supabase.from("product_includes").select("product_id, included_product_id").eq("org_id", orgId),
      ]);
      const owned = new Set((ents.data ?? []).map((e) => e.product_id));
      const all = products.data ?? [];
      const courses = new Set((enrol.data ?? []).map((e) => e.course_id));
      (pc.data ?? []).forEach((l) => owned.has(l.product_id) && courses.add(l.course_id));
      if (all.some((p) => p.includes_all_courses && owned.has(p.id))) (courseRows.data ?? []).forEach((c) => courses.add(c.id));
      const collections = new Set<string>();
      (pcol.data ?? []).forEach((l) => owned.has(l.product_id) && collections.add(l.collection_id));
      const events = new Set<string>();
      (pev.data ?? []).forEach((l) => owned.has(l.product_id) && events.add(l.event_id));
      const podcast = all.some((p) => p.includes_podcast && owned.has(p.id));
      const productForCourse = (id: string) => all.find((p) => (pc.data ?? []).some((l) => l.product_id === p.id && l.course_id === id)) ?? all.find((p) => p.includes_all_courses);
      const productForCollection = (id: string) => all.find((p) => (pcol.data ?? []).some((l) => l.product_id === p.id && l.collection_id === id));
      const productForEvent = (id: string) => all.find((p) => (pev.data ?? []).some((l) => l.product_id === p.id && l.event_id === id));
      const podcastProduct = all.find((p) => p.includes_podcast);
      const sessionProduct = all.find((p) => p.session_credits > 0);
      return {
        owned, courses, collections, events, podcast, products: all,
        programs: all.filter(showsOnCards), ownedPrograms: all.filter((p) => isProgram(p) && owned.has(p.id) && !(ents.data ?? []).some((e) => e.product_id === p.id && e.granted_via && owned.has(e.granted_via))),
        links: { pc: pc.data ?? [], pev: pev.data ?? [], pcol: pcol.data ?? [], pin: pin.data ?? [] },
        productForCourse, productForCollection, productForEvent, podcastProduct, sessionProduct,
      };
    },
  });
}
