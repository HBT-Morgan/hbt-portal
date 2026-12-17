import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useMemberAccess } from "@/lib/access";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";

import { daysLabel, workshopDays, type WorkshopSchedule } from "@/lib/workshop";
import { dateState, FEATURED_WORKSHOP_SLUG, formatAllowed, type WorkshopFormats } from "@/lib/workshops";

export type WorkshopDate = WorkshopSchedule & { id: string; status: string; note: string | null; sold_out?: boolean; in_person_available?: boolean; virtual_available?: boolean; registration_opens_on?: string | null; registration_closes_on?: string | null };
export const WORKSHOP_EVENT_COLS = "id, title, slug, formats, venue_name, venue_address, venue_map_url, venue_hotel_url, price_full_cents, installment_2_cents, installment_3_cents, installment_interval_days, program_only, prework_checklist, cover_image_url, description_html";
const DATE_COLS = "id, starts_on, ends_on, status, note, days, start_time, end_time, timezone, sold_out, in_person_available, virtual_available, registration_opens_on, registration_closes_on";

/** Member-facing state of a date ("full" when sold out, closed or not yet open). */
export const isOpen = (d: WorkshopDate) => dateState(d) === "open";
/** Next open date (falls back to the first listed). */
export const nextWorkshopDate = (dates: WorkshopDate[] | undefined) => {
  const upcoming = dates?.filter((d) => dateState(d) !== "hidden");
  return upcoming?.find(isOpen) ?? upcoming?.[0] ?? null;
};
export const dateBadge = (d: WorkshopDate) => ({ open: "Open", full: "Full", not_yet: "Opens soon", closed: "Registration closed", hidden: "" })[dateState(d)];
export const datePickable = (formats: WorkshopFormats, d: WorkshopDate, mode: "in_person" | "virtual") => isOpen(d) && formatAllowed(formats, d, mode);
export const workshopHeadline = (d: WorkshopDate | null) => d ? `Marriage Transformation in ${workshopDays(d)} Powerful Days` : "Marriage Transformation, Live With Brad";

export function formatWorkshopDate(date: WorkshopDate, short = false) {
  const start = new Date(`${date.starts_on}T12:00:00`);
  const end = new Date(`${date.ends_on}T12:00:00`);
  const month = start.toLocaleDateString("en-US", { month: "short" });
  const year = start.getFullYear();
  const endMonth = end.toLocaleDateString("en-US", { month: "short" });
  const span = date.ends_on === date.starts_on ? `${month} ${start.getDate()}` : endMonth !== month ? `${month} ${start.getDate()}–${endMonth} ${end.getDate()}` : `${month} ${start.getDate()}–${end.getDate()}`;
  return short ? span : `${span}, ${year}`;
}

export function useWorkshop() {
  const { org, userId } = useOrg();
  const access = useMemberAccess(org.id, userId);
  return useQuery({
    queryKey: ["workshop", org.id, userId, access.data ? [...access.data.events].join() : ""],
    enabled: !!access.data,
    queryFn: async () => {
      const eventResult = await supabase.from("program_events").select(WORKSHOP_EVENT_COLS).eq("org_id", org.id).eq("slug", FEATURED_WORKSHOP_SLUG).single();
      if (eventResult.error) throw eventResult.error;
      const event = eventResult.data;
      const [dates, registration, products] = await Promise.all([
        supabase.from("event_dates").select(DATE_COLS).eq("event_id", event.id).neq("status", "cancelled").order("starts_on"),
        supabase.from("event_registrations").select("id, event_date_id, status, attendance, purchase_id").eq("event_id", event.id).eq("user_id", userId).maybeSingle(),
        supabase.from("products").select("id, slug, purchase_url, price_cents").eq("org_id", org.id).eq("slug", "couple-program").single(),
      ]);
      const rows = ((dates.data ?? []) as WorkshopDate[]).filter((d) => dateState(d) !== "hidden");
      const selected = rows.find((d) => d.id === registration.data?.event_date_id) ?? null;
      return { event, dates: rows, registration: registration.data, selected, enrolled: access.data?.events.has(event.id) ?? false, purchaseUrl: products.data?.purchase_url ?? null, programPrice: (products.data?.price_cents as number | null) ?? null };
    },
  });
}

export function WorkshopDatePicker({ compact = false }: { compact?: boolean }) {
  const workshop = useWorkshop();
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<"in_person" | "virtual" | null>(null);
  const [changing, setChanging] = React.useState(false);
  async function request(eventId: string, dateId: string) {
    const m = mode ?? (data?.event.formats === "virtual" ? "virtual" : data?.event.formats === "in_person" ? "in_person" : null);
    if (!m) { toast.error("Choose in person or virtual first"); return; }
    setBusy(dateId);
    const { error } = await supabase.rpc("request_workshop_date", { _event: eventId, _date: dateId, _attendance: m });
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success("Your preferred weekend was sent to the HBT team");
    setChanging(false);
    qc.invalidateQueries({ queryKey: ["workshop"] });
  }
  const data = workshop.data;
  if (!data?.enrolled) return null;
  const formats = (data.event.formats ?? "both") as WorkshopFormats;
  const modes = (["in_person", "virtual"] as const).filter((m) => formats === "both" || formats === m);
  const chosen = mode ?? (modes.length === 1 ? modes[0]! : null);
  const muted = compact ? "text-on-dark-muted" : "text-muted-foreground";
  if (data.selected && !changing) return <p className={`mt-3 text-sm ${muted}`}>{data.registration?.status === "confirmed" ? "Your weekend" : "Preferred weekend"}: <strong className={compact ? "text-on-dark" : "text-foreground"}>{formatWorkshopDate(data.selected, true)} · {attendanceLabel(data.registration?.attendance)}</strong>{data.registration?.status === "requested" ? " · awaiting confirmation " : " "}{data.registration?.status === "requested" && <button type="button" className="underline" onClick={() => setChanging(true)}>Change</button>}</p>;
  return (
    <div className="mt-4">
      <p className={`text-sm ${muted}`}>1. How will you attend?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {modes.map((m) => <Button key={m} size="sm" variant={chosen === m ? "default" : compact ? "secondary" : "outline"} aria-pressed={chosen === m} onClick={() => setMode(m)}>{attendanceLabel(m)}</Button>)}
      </div>
      <p className={`mt-3 text-sm ${muted}`}>2. Choose your weekend. Our team will confirm.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {data.dates.filter((d) => chosen ? datePickable(formats, d, chosen) : isOpen(d)).map((date) => <Button key={date.id} size="sm" variant={compact ? "secondary" : "outline"} disabled={busy === date.id} onClick={() => request(data.event.id, date.id)}><CalendarDays className="h-4 w-4" />{formatWorkshopDate(date, true)} · {daysLabel(date)}</Button>)}
      </div>
    </div>
  );
}

export function WorkshopCallout() {
  const workshop = useWorkshop();
  const data = workshop.data;
  return (
    <section className="mt-8 overflow-hidden rounded-2xl bg-navy px-6 py-7 text-on-dark sm:px-8">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold">The Live Couples Workshop · Tulsa or Zoom</p>
      <div className="mt-2 grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <h2 className="font-display text-3xl sm:text-4xl">{workshopHeadline(nextWorkshopDate(data?.dates))}</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {(data?.dates ?? []).slice(0, 2).map((date) => <span key={date.id} className="rounded-full border border-gold/40 px-3 py-1.5 text-sm text-on-dark-muted">{formatWorkshopDate(date)} · {daysLabel(date)} · {isOpen(date) ? "In person or virtual" : dateBadge(date)}</span>)}
          </div>
          {data?.enrolled && <div className="mt-3 flex items-center gap-2 text-sm text-gold"><CheckCircle2 className="h-4 w-4" /> You're enrolled</div>}
          <WorkshopDatePicker compact />
        </div>
        <Button asChild className="bg-cta text-on-dark hover:bg-cta-hover"><Link to="/workshop">{data?.enrolled ? "Workshop details" : "See the workshop"}</Link></Button>
      </div>
    </section>
  );
}

import React from "react";

export function attendanceLabel(a: string | null | undefined) {
  return a === "in_person" ? "In person (Tulsa)" : a === "virtual" ? "Virtual (Zoom)" : "Format not chosen";
}