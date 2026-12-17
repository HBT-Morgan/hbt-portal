import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { typedSessionsLabel } from "@/lib/session-types";
import { includedBullets, type Attendance, type Inclusions } from "@/lib/programs";

/** Everything the Programs admin needs: programs, inclusion links and the pickable catalog. */
export function useProgramCatalog(orgId: string) {
  return useQuery({
    queryKey: ["admin-programs", orgId],
    queryFn: async () => {
      const [p, c, col, ev, dates, pc, pcol, pev, pin, th, types, psi] = await Promise.all([
        supabase.from("products").select("*").eq("org_id", orgId).order("position"),
        supabase.from("courses").select("id, title").eq("org_id", orgId).order("position"),
        supabase.from("download_collections").select("id, title").eq("org_id", orgId).order("position"),
        supabase.from("program_events").select("id, title, kind").eq("org_id", orgId).order("position"),
        supabase.from("event_dates").select("id, event_id, starts_on, ends_on, status").eq("org_id", orgId).order("starts_on"),
        supabase.from("product_courses").select("product_id, course_id").eq("org_id", orgId),
        supabase.from("product_collections").select("product_id, collection_id").eq("org_id", orgId),
        supabase.from("product_events").select("product_id, event_id, event_date_id, attendance").eq("org_id", orgId),
        supabase.from("product_includes").select("product_id, included_product_id").eq("org_id", orgId),
        supabase.from("therapists").select("id, display_name, active, is_mock").eq("org_id", orgId).order("display_name"),
        supabase.from("therapist_session_types").select("id, therapist_id, name, minutes, price_cents, active, is_standard, sort").eq("org_id", orgId).order("sort"),
        supabase.from("product_session_inclusions").select("product_id, session_type_id, quantity").eq("org_id", orgId),
      ]);
      return {
        programs: p.data ?? [], courses: c.data ?? [], collections: col.data ?? [], events: ev.data ?? [], dates: dates.data ?? [],
        pc: pc.data ?? [], pcol: pcol.data ?? [], pev: pev.data ?? [], pin: pin.data ?? [], therapists: th.data ?? [], types: types.data ?? [], psi: psi.data ?? [],
      };
    },
  });
}
export type Catalog = NonNullable<ReturnType<typeof useProgramCatalog>["data"]>;
export const isWorkshopKind = (k: string) => k === "intensive" || k === "workshop";

/** Resolved inclusions for one program from catalog rows. */
export function inclusionsOf(cat: Pick<Catalog, "programs" | "courses" | "collections" | "events" | "dates" | "pc" | "pcol" | "pev" | "pin"> & { therapists?: { id: string; display_name: string }[]; types?: Catalog["types"]; psi?: Catalog["psi"] }, id: string): Inclusions {
  const p = cat.programs.find((x) => x.id === id);
  const evs = cat.pev.filter((l) => l.product_id === id);
  const title = (eid: string) => cat.events.find((e) => e.id === eid);
  return {
    allCourses: !!p?.includes_all_courses,
    courses: p?.includes_all_courses ? [] : cat.pc.filter((l) => l.product_id === id).map((l) => cat.courses.find((c) => c.id === l.course_id)?.title ?? "").filter(Boolean),
    groups: evs.filter((l) => !isWorkshopKind(title(l.event_id)?.kind ?? "")).map((l) => title(l.event_id)?.title ?? "").filter(Boolean),
    workshops: evs.filter((l) => isWorkshopKind(title(l.event_id)?.kind ?? "")).map((l) => {
      const d = cat.dates.find((x) => x.id === l.event_date_id);
      return { title: title(l.event_id)?.title ?? "Workshop", attendance: l.attendance as Attendance, date: d ? new Date(`${d.starts_on}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null };
    }),
    collections: cat.pcol.filter((l) => l.product_id === id).map((l) => cat.collections.find((c) => c.id === l.collection_id)?.title ?? "").filter(Boolean),
    podcast: !!p?.includes_podcast,
    credits: p?.session_credits ?? 0,
    creditsWith: p?.session_credits_therapist_id ? (cat.therapists?.find((t) => t.id === p.session_credits_therapist_id)?.display_name ?? null) : null,
    typed: (cat.psi ?? []).filter((l) => l.product_id === id).map((l) => {
      const t = cat.types?.find((x) => x.id === l.session_type_id);
      return t ? typedSessionsLabel(l.quantity, t.name, cat.therapists?.find((x) => x.id === t.therapist_id)?.display_name ?? "your therapist", t.minutes) : "";
    }).filter(Boolean),
    nested: cat.pin.filter((l) => l.product_id === id).map((l) => cat.programs.find((x) => x.id === l.included_product_id)?.name ?? "").filter(Boolean),
  };
}
export const countInclusions = (i: Inclusions) =>
  i.courses.length + (i.allCourses ? 1 : 0) + i.groups.length + i.workshops.length + i.collections.length + (i.podcast ? 1 : 0) + (i.credits > 0 ? 1 : 0) + (i.typed?.length ?? 0) + i.nested.length;
export const bulletsFor = (cat: Catalog, id: string) => includedBullets(inclusionsOf(cat, id), cat.programs.find((p) => p.id === id)?.included_overrides);
