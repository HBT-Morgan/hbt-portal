import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { WeeklyHours } from "@/lib/scheduling/time";
import { usePartner } from "@/components/partner/partner-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/therapist/availability")({
  head: () => ({ meta: [{ title: "Availability | HBT Therapist" }, { name: "description", content: "Your weekly hours, time off and meeting link." }, { property: "og:title", content: "Availability | HBT Therapist" }, { property: "og:description", content: "Your weekly hours, time off and meeting link." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Availability,
});

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TZS = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "Europe/London", "Australia/Sydney"];

function Availability() {
  const p = usePartner();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["partner-availability", p.therapistId],
    queryFn: async () => {
      const [t, l, o] = await Promise.all([
        supabase.from("therapists").select("weekly_hours, timezone").eq("id", p.therapistId).single(),
        supabase.from("therapist_links").select("meeting_url").eq("therapist_id", p.therapistId).maybeSingle(),
        supabase.from("therapist_overrides").select("date, hours").eq("therapist_id", p.therapistId).gte("date", new Date().toISOString().slice(0, 10)).order("date"),
      ]);
      return { weekly: (t.data?.weekly_hours ?? {}) as WeeklyHours, tz: t.data?.timezone ?? p.timezone, link: l.data?.meeting_url ?? "", off: (o.data ?? []).filter((x) => Array.isArray(x.hours) && !(x.hours as unknown[]).length).map((x) => x.date) };
    },
  });
  const [days, setDays] = useState(DAYS.map(() => ({ on: false, start: "09:00", end: "17:00" })));
  const [tz, setTz] = useState(p.timezone);
  const [link, setLink] = useState("");
  const [offDate, setOffDate] = useState("");
  useEffect(() => {
    if (!data) return;
    setDays(DAYS.map((_, i) => { const r = data.weekly[String(i + 1)]?.[0]; return r ? { on: true, start: r[0], end: r[1] } : { on: false, start: "09:00", end: "17:00" }; }));
    setTz(data.tz); setLink(data.link);
  }, [data]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["partner-availability"] }); qc.invalidateQueries({ queryKey: ["partner-ctx"] }); };

  async function save() {
    const weekly: WeeklyHours = {};
    days.forEach((d, i) => { if (d.on && d.start < d.end) weekly[String(i + 1)] = [[d.start, d.end]]; });
    const { error } = await supabase.rpc("partner_update_availability", { _weekly: weekly, _tz: tz, _meeting_url: link.trim() });
    if (error) { toast.error(error.message); return; }
    toast.success("Availability saved"); refresh();
  }
  async function timeOff(date: string, off: boolean) {
    if (!date) return;
    const { error } = await supabase.rpc("partner_set_time_off", { _date: date, _off: off });
    if (error) { toast.error(error.message); return; }
    setOffDate(""); refresh();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Availability</h1>
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Weekly hours</h2>
        {days.map((d, i) => (
          <div key={DAYS[i]} className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex w-24 items-center gap-2"><Switch checked={d.on} onCheckedChange={(on) => setDays(days.map((x, j) => (j === i ? { ...x, on } : x)))} aria-label={`${DAYS[i]} available`} />{DAYS[i]}</label>
            <Input type="time" className="w-32" disabled={!d.on} value={d.start} aria-label={`${DAYS[i]} start`} onChange={(e) => setDays(days.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
            <Input type="time" className="w-32" disabled={!d.on} value={d.end} aria-label={`${DAYS[i]} end`} onChange={(e) => setDays(days.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Time zone</Label>
            <Select value={tz} onValueChange={setTz}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{TZS.map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, " ")}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="space-y-1"><Label htmlFor="link">Default meeting link</Label><Input id="link" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} /></div>
        </div>
        <Button onClick={save}>Save availability</Button>
      </section>
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Time off</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label htmlFor="off">Day off</Label><Input id="off" type="date" value={offDate} onChange={(e) => setOffDate(e.target.value)} /></div>
          <Button variant="outline" onClick={() => timeOff(offDate, true)}>Add day off</Button>
        </div>
        <ul className="divide-y text-sm">
          {(data?.off ?? []).map((d) => <li key={d} className="flex items-center justify-between py-2"><span>{d}</span><Button size="sm" variant="ghost" onClick={() => timeOff(d, false)}>Remove</Button></li>)}
          {!data?.off.length && <li className="py-2 text-muted-foreground">No upcoming days off.</li>}
        </ul>
      </section>
    </div>
  );
}
