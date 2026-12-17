import { WaitlistQueue } from "@/components/portal/WaitlistQueue";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Video } from "lucide-react";
import { formatInTz, ymdInTz } from "@/lib/scheduling/time";
import { countdown } from "@/components/portal/SessionReminder";
import { TestBadge } from "@/components/portal/Events";
import { STATUS_LABEL, usePartnerSessions, type PartnerSession } from "@/components/partner/partner-data";
import { usePartner } from "@/components/partner/partner-context";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/therapist/")({
  head: () => ({ meta: [{ title: "Upcoming sessions | HBT Therapist" }, { name: "description", content: "Your upcoming HBT sessions." }, { property: "og:title", content: "Upcoming sessions | HBT Therapist" }, { property: "og:description", content: "Your upcoming HBT sessions." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Upcoming,
});

function Upcoming() {
  const p = usePartner();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const range = useMemo(() => { const from = new Date(); from.setHours(0, 0, 0, 0); return { from, to: new Date(from.getTime() + 61 * 86400e3) }; }, []);
  const { data, isLoading } = usePartnerSessions(range.from, range.to, "partner_upcoming");
  const list = (data ?? []).filter((s) => ["booked", "confirmed"].includes(s.status) && new Date(s.ends_at).getTime() > now);
  const today = ymdInTz(new Date(), p.timezone);
  const byDay = new Map<string, PartnerSession[]>();
  for (const s of list) { const d = ymdInTz(new Date(s.starts_at), p.timezone); byDay.set(d, [...(byDay.get(d) ?? []), s]); }
  const todays = byDay.get(today) ?? [];
  const next = list[0];
  const time = (iso: string) => formatInTz(iso, p.timezone, { hour: "numeric", minute: "2-digit" });

  return (
    <div>
      <h1 className="text-3xl font-semibold">Upcoming sessions</h1>
      <p className="mt-1 text-sm text-muted-foreground">Today and the next 60 days, in your time zone ({p.timezone.replace(/_/g, " ")}).</p>

      <section aria-label="Today" className="mt-6 rounded-2xl bg-navy p-5 text-on-dark">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-light">Today</p>
        {todays.length ? (
          <div className="mt-3 flex gap-3 overflow-x-auto">
            {todays.map((s) => <div key={s.id} className="min-w-40 rounded-xl bg-navy-deep p-3 text-sm"><p className="font-display text-xl">{time(s.starts_at)}</p><p className="text-on-dark-muted">{s.client_name ?? "Client"}</p></div>)}
          </div>
        ) : <p className="mt-2 text-sm text-on-dark-muted">No sessions today.</p>}
        {next && <p className="mt-4 text-sm">Next session in <span className="font-semibold">{countdown(new Date(next.starts_at).getTime() - now)}</span></p>}
      </section>

      {isLoading && <p className="mt-6 text-muted-foreground">Loading…</p>}
      {!isLoading && !list.length && <p className="mt-6 rounded-xl border bg-card p-5 text-sm text-muted-foreground">Nothing booked in the next 60 days.</p>}
      {[...byDay.entries()].map(([day, ss]) => (
        <section key={day} className="mt-6">
          <h2 className="text-lg font-semibold">{day === today ? "Today" : formatInTz(ss[0]?.starts_at ?? new Date().toISOString(), p.timezone, { weekday: "long", month: "long", day: "numeric" })}</h2>
          <div className="mt-2 divide-y rounded-xl border bg-card">
            {ss.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <p className="font-semibold">{time(s.starts_at)} – {time(s.ends_at)} {s.is_test && <TestBadge />}</p>
                  <p className="text-muted-foreground">{s.client_name ?? "Client"} · {s.session_type ?? "Session"} · {STATUS_LABEL[s.status]}</p>
                  {s.client_email && <p className="text-xs text-muted-foreground">{s.client_email}</p>}
                </div>
                {s.join_url ? <Button asChild size="sm"><a href={s.join_url} target="_blank" rel="noopener noreferrer"><Video className="h-4 w-4" /> Join</a></Button> : <span className="text-xs text-muted-foreground">No meeting link, add one under Availability</span>}
              </div>
            ))}
          </div>
        </section>
      ))}
      <WaitlistQueue therapistId={p.therapistId} />
    </div>
  );
}
