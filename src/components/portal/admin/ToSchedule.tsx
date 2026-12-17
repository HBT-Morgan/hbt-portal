import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { scheduleTask } from "@/lib/scheduling/sessions.functions";
import { lengthLabel, typedSessionsLabel } from "@/lib/session-types";
import { TestBadge } from "@/components/portal/Events";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Task = { id: string; user_id: string; therapist_id: string; session_type_id: string; reason: string; sessions_owed: number; is_test: boolean; created_at: string; therapist_session_types: { name: string; minutes: number } | null; therapists: { display_name: string } | null };

/** Admin → 1 on 1 Sessions → To schedule: team-scheduled sessions (and types still waiting for a calendar). */
export function ToSchedule({ people }: { people: { id: string; name: string; email: string }[] }) {
  const { org } = useOrg();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["schedule-tasks", org.id],
    queryFn: async () => ((await supabase.from("session_schedule_tasks").select("id, user_id, therapist_id, session_type_id, reason, sessions_owed, is_test, created_at, therapist_session_types(name, minutes), therapists(display_name)").eq("org_id", org.id).eq("status", "open").order("created_at")).data ?? []) as unknown as Task[],
  });
  const [open, setOpen] = useState<string | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ["schedule-tasks"] }); qc.invalidateQueries({ queryKey: ["admin-sessions"] }); setOpen(null); };
  async function close(id: string) {
    const { error } = await supabase.from("session_schedule_tasks").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Marked as handled"); done(); }
  }
  const person = (id: string) => people.find((p) => p.id === id);
  return (
    <div className="divide-y rounded-xl border bg-card" data-to-schedule>
      {(data ?? []).length === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing to schedule.</p>}
      {(data ?? []).map((k) => (
        <div key={k.id} className="p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">{person(k.user_id)?.name ?? "Client"} {k.is_test && <TestBadge />}</p>
              <p className="text-muted-foreground">{typedSessionsLabel(k.sessions_owed, k.therapist_session_types?.name ?? "Session", k.therapists?.display_name ?? "", k.therapist_session_types?.minutes ?? 60)} owed · {k.reason === "team_scheduled" ? "Team schedules" : "Waiting for a booking calendar"}</p>
            </div>
            <div className="flex gap-2">
              {k.reason === "team_scheduled" && <Button size="sm" onClick={() => setOpen(open === k.id ? null : k.id)}>Book dates</Button>}
              <Button size="sm" variant="outline" onClick={() => close(k.id)}>Mark handled</Button>
            </div>
          </div>
          {open === k.id && <BookDates task={k} onDone={done} />}
        </div>
      ))}
    </div>
  );
}

/** One owed session as one or more appointments (can be on different days); the paid price is split evenly for payroll. */
function BookDates({ task, onDone }: { task: Task; onDone: () => void }) {
  const run = useServerFn(scheduleTask);
  const per = Math.min(task.therapist_session_types?.minutes ?? 90, 90);
  const [rows, setRows] = useState([{ date: "", time: "09:00", minutes: String(per) }]);
  const [busy, setBusy] = useState(false);
  async function go() {
    const appointments = rows.map((r) => { const s = new Date(`${r.date}T${r.time}`); return { startsAt: s.toISOString(), endsAt: new Date(s.getTime() + Number(r.minutes) * 60e3).toISOString() }; });
    if (rows.some((r) => !r.date) || appointments.some((a) => Number.isNaN(new Date(a.startsAt).getTime()))) { toast.error("Pick a date and time for each appointment"); return; }
    setBusy(true);
    const r = await run({ data: { taskId: task.id, appointments } });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(`Booked ${appointments.length} appointment${appointments.length === 1 ? "" : "s"}`);
    onDone();
  }
  return (
    <div className="mt-3 space-y-2 rounded-lg bg-background p-3">
      <p className="text-xs text-muted-foreground">Books 1 {task.therapist_session_types?.name} ({lengthLabel(task.therapist_session_types?.minutes ?? 60)}) as one or more appointments in your time zone.</p>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-2">
          <div className="space-y-1"><Label>Date</Label><Input type="date" value={r.date} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} /></div>
          <div className="space-y-1"><Label>Start</Label><Input type="time" value={r.time} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))} /></div>
          <div className="space-y-1"><Label>Minutes</Label><Input type="number" min={15} max={720} className="w-24" value={r.minutes} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)))} /></div>
          {rows.length > 1 && <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>}
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={rows.length >= 10} onClick={() => setRows([...rows, { ...rows[rows.length - 1]!, date: "" }])}>Add appointment</Button>
        <Button size="sm" disabled={busy} onClick={go}>{busy ? "Booking…" : "Book appointments"}</Button>
      </div>
    </div>
  );
}
