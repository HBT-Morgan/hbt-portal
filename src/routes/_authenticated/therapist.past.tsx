import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { formatInTz } from "@/lib/scheduling/time";
import { TestBadge } from "@/components/portal/Events";
import { STATUS_LABEL, usePartnerSessions } from "@/components/partner/partner-data";
import { usePartner } from "@/components/partner/partner-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/therapist/past")({
  head: () => ({ meta: [{ title: "Past sessions | HBT Therapist" }, { name: "description", content: "Mark your past HBT sessions completed or no-show." }, { property: "og:title", content: "Past sessions | HBT Therapist" }, { property: "og:description", content: "Mark your past HBT sessions completed or no-show." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Past,
});

const ymd = (d: Date) => d.toISOString().slice(0, 10);

function Past() {
  const p = usePartner();
  const qc = useQueryClient();
  const [fromS, setFrom] = useState(() => ymd(new Date(Date.now() - 30 * 86400e3)));
  const [toS, setTo] = useState(() => ymd(new Date()));
  const range = useMemo(() => ({ from: new Date(`${fromS}T00:00:00`), to: new Date(Math.min(new Date(`${toS}T23:59:59`).getTime() + 1000, Date.now())) }), [fromS, toS]);
  const { data } = usePartnerSessions(range.from, range.to, "partner_past");
  const list = [...(data ?? [])].reverse();

  async function mark(id: string, status: "completed" | "no_show") {
    if (status === "no_show" && !window.confirm("Mark as no-show? The client's session is used and this is logged.")) return;
    const { error } = await supabase.rpc("therapist_set_status", { _session: id, _status: status });
    if (error) { toast.error(error.message.includes("LOCKED") ? "This session is in a paid period." : error.message); return; }
    toast.success("Updated");
    qc.invalidateQueries({ queryKey: ["partner-sessions"] });
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold">Past sessions</h1>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1"><Label htmlFor="from">From</Label><Input id="from" type="date" value={fromS} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="to">To</Label><Input id="to" type="date" value={toS} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <div className="mt-4 divide-y rounded-xl border bg-card">
        {list.length ? list.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <div>
              <p className="font-semibold">{formatInTz(s.starts_at, p.timezone, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} {s.is_test && <TestBadge />}</p>
              <p className="text-muted-foreground">{s.client_name ?? "Client"} · {s.session_type ?? "Session"} · {STATUS_LABEL[s.status]}{s.paid ? " · paid" : ""}</p>
            </div>
            {["booked", "confirmed"].includes(s.status) && !s.paid && (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => mark(s.id, "completed")}>Completed</Button>
                <Button size="sm" variant="outline" onClick={() => mark(s.id, "no_show")}>No-show</Button>
              </div>
            )}
          </div>
        )) : <p className="p-4 text-sm text-muted-foreground">No sessions in this range.</p>}
      </div>
    </div>
  );
}
