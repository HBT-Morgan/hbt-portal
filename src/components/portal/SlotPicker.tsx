import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { listSlots } from "@/lib/scheduling/sessions.functions";
import { formatInTz } from "@/lib/scheduling/time";
import { Button } from "@/components/ui/button";

export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Date + time picker over a therapist's open slots, shown in the viewer's local timezone. */
export function SlotPicker({ therapistId, sessionTypeId, asAdmin, onPick, days = 60 }: { therapistId: string; sessionTypeId?: string | null; asAdmin?: boolean; onPick: (iso: string) => void; days?: number }) {
  const fetchSlots = useServerFn(listSlots);
  const tz = localTz();
  const [day, setDay] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["slots", therapistId, sessionTypeId ?? null, !!asAdmin],
    queryFn: async () => {
      const from = new Date();
      const to = new Date(from.getTime() + days * 86400e3);
      const r = await fetchSlots({ data: { therapistId, sessionTypeId: sessionTypeId ?? null, from: from.toISOString(), to: to.toISOString(), asAdmin: !!asAdmin } });
      if (!r.ok) throw new Error(r.error);
      return r.data;
    },
  });
  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of data ?? []) {
      const k = formatInTz(s, tz, { year: "numeric", month: "2-digit", day: "2-digit" });
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [data, tz]);
  const dayKeys = [...byDay.keys()];
  const active = day ?? dayKeys[0] ?? null;

  if (isLoading) return <p className="text-sm text-muted-foreground">Finding open times…</p>;
  if (!dayKeys.length) return <p className="text-sm text-muted-foreground">No open times in the next {days} days.</p>;
  return (
    <div>
      <p className="text-sm font-semibold">Pick a date</p>
      <div className="-mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-2">
        {dayKeys.map((k) => {
          const first = byDay.get(k)![0]!;
          const on = k === active;
          return (
            <button key={k} type="button" onClick={() => { setDay(k); setPicked(null); }}
              className={`flex w-16 shrink-0 flex-col items-center rounded-xl border px-2 py-2 text-xs transition ${on ? "border-primary bg-row-active font-semibold text-primary" : "bg-card hover:bg-row-hover"}`}>
              <span>{formatInTz(first, tz, { weekday: "short" })}</span>
              <span className="font-display text-xl">{formatInTz(first, tz, { day: "numeric" })}</span>
              <span>{formatInTz(first, tz, { month: "short" })}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-sm font-semibold">Pick a time <span className="font-normal text-muted-foreground">· shown in your time ({tz.replace(/_/g, " ")})</span></p>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {(active ? byDay.get(active) ?? [] : []).map((s) => (
          <Button key={s} type="button" variant={picked === s ? "default" : "outline"} size="sm" onClick={() => { setPicked(s); onPick(s); }}>
            {formatInTz(s, tz, { hour: "numeric", minute: "2-digit" })}
          </Button>
        ))}
      </div>
    </div>
  );
}
