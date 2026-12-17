import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AUDIENCES, WORKSHOP_KINDS } from "@/lib/workshops";
import { formatWorkshopDate } from "@/components/portal/WorkshopCallout";

export const Route = createFileRoute("/_authenticated/_portal/admin/workshops/")({
  head: () => ({ meta: [{ title: "Workshops | Healing Broken Trust Admin" }, { name: "description", content: "Manage Healing Broken Trust workshops, dates and registrations." }, { property: "og:title", content: "Workshops | Healing Broken Trust Admin" }, { property: "og:description", content: "Manage Healing Broken Trust workshops, dates and registrations." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: WorkshopsAdmin,
});

export function useAdminWorkshops(orgId: string) {
  return useQuery({
    queryKey: ["admin-workshops", orgId],
    queryFn: async () => {
      const [ev, dates, regs] = await Promise.all([
        supabase.from("program_events").select("id, title, slug, audience, formats, published, position, kind").eq("org_id", orgId).in("kind", [...WORKSHOP_KINDS]).order("position"),
        supabase.from("event_dates").select("*").eq("org_id", orgId).order("starts_on"),
        supabase.from("event_registrations").select("id, event_id, event_date_id, status").eq("org_id", orgId),
      ]);
      return { workshops: ev.data ?? [], dates: dates.data ?? [], regs: regs.data ?? [] };
    },
  });
}

function WorkshopsAdmin() {
  const { org } = useOrg();
  const { data } = useAdminWorkshops(org.id);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Workshops</h1>
        <Button asChild><Link to="/admin/workshops/$workshopId" params={{ workshopId: "new" }}><Plus /> Create workshop</Link></Button>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Every workshop page, Home banner, program card, checkout and Healing Guide answer reads from these records. Dates with registrations can be cancelled, never deleted.</p>
      <div className="mt-6 space-y-3">
        {data?.workshops.map((w) => {
          const upcoming = data.dates.filter((d) => d.event_id === w.id && d.ends_on >= today && d.status !== "cancelled");
          const regs = data.regs.filter((r) => r.event_id === w.id);
          return (
            <div key={w.id} data-workshop-row className="rounded-xl border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link to="/admin/workshops/$workshopId" params={{ workshopId: w.id }} className="font-semibold hover:underline">{w.title}</Link>
                  <div className="mt-1 flex flex-wrap gap-2 text-xs">
                    <Badge variant={w.published ? "default" : "outline"}>{w.published ? "Published" : "Hidden"}</Badge>
                    {w.audience && <Badge variant="outline">{AUDIENCES[w.audience as keyof typeof AUDIENCES]}</Badge>}
                    <Badge variant="outline">{w.formats === "both" ? "In person or virtual" : w.formats === "virtual" ? "Virtual" : "In person"}</Badge>
                    <span className="text-muted-foreground">{regs.length} registration{regs.length === 1 ? "" : "s"} · {regs.filter((r) => r.status === "confirmed").length} confirmed</span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{upcoming.length ? upcoming.slice(0, 4).map((d) => `${formatWorkshopDate(d as never, true)}${d.sold_out || d.status === "full" ? " (full)" : ""}`).join(" · ") : "No upcoming dates"}</p>
                </div>
                <div className="flex gap-2">
                  <Button asChild size="sm" variant="outline"><Link to="/admin/workshops/$workshopId" params={{ workshopId: w.id }} hash="dates"><CalendarPlus /> Add date</Link></Button>
                  <Button asChild size="sm"><Link to="/admin/workshops/$workshopId" params={{ workshopId: w.id }}>Edit</Link></Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
