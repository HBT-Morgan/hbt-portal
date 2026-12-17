import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatInTz } from "@/lib/scheduling/time";
import { Button } from "@/components/ui/button";

const KEY = "hbt-reminder-collapsed";
export const JOIN_OPENS_MIN = 10;

export type NextSession = { session_id: string; starts_at: string; ends_at: string; therapist_name: string | null; timezone: string | null; has_link: boolean; join_url: string | null };

/** Pure state for the join button, exported for QA. */
export function joinState(s: Pick<NextSession, "starts_at" | "ends_at" | "has_link" | "join_url">, now: number) {
  if (!s.has_link) return "missing" as const;
  const opens = new Date(s.starts_at).getTime() - JOIN_OPENS_MIN * 60e3;
  if (now < opens) return "waiting" as const;
  if (now > new Date(s.ends_at).getTime()) return "ended" as const;
  return s.join_url ? ("open" as const) : ("waiting" as const);
}

export function countdown(ms: number) {
  if (ms <= 0) return "Starting now";
  const d = Math.floor(ms / 86400e3), h = Math.floor((ms % 86400e3) / 3600e3), m = Math.floor((ms % 3600e3) / 60e3), sec = Math.floor((ms % 60e3) / 1000);
  if (ms < 3600e3) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

export function SessionReminder() {
  const { data, refetch } = useQuery({
    queryKey: ["next-session"],
    queryFn: async () => ((await supabase.rpc("my_next_session")).data?.[0] ?? null) as NextSession | null,
    refetchInterval: 60_000,
  });
  const [now, setNow] = useState(() => Date.now());
  const [collapsedAt, setCollapsedAt] = useState<string | null>(null);
  useEffect(() => { try { setCollapsedAt(localStorage.getItem(KEY)); } catch { /* ignore */ } }, []);
  const start = data ? new Date(data.starts_at).getTime() : 0;
  const inLastHour = data ? start - now < 3600e3 : false;
  useEffect(() => {
    if (!data) return;
    const t = setInterval(() => setNow(Date.now()), inLastHour ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [data, inLastHour]);
  // Refetch when the join window opens so the link arrives.
  const state = data ? joinState(data, now) : null;
  useEffect(() => { if (state === "waiting" && start - now < JOIN_OPENS_MIN * 60e3) void refetch(); }, [state, start, now, refetch]);
  if (!data || state === "ended") return null;

  const within24h = start - now < 86400e3;
  // Collapsing is remembered per device, but the banner re-expands within 24h of the session.
  const collapsed = collapsedAt === data.session_id && !within24h;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = `${formatInTz(data.starts_at, tz, { weekday: "long", month: "long", day: "numeric" })} at ${formatInTz(data.starts_at, tz, { hour: "numeric", minute: "2-digit" })}`;
  const tzShort = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(data.starts_at)).find((p) => p.type === "timeZoneName")?.value ?? tz;
  const toggle = () => {
    const v = collapsed ? null : data.session_id;
    try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* ignore */ }
    setCollapsedAt(v);
  };
  const join = state === "open" ? (
    <Button asChild size="sm" className="bg-terracotta text-on-dark hover:bg-terracotta-hover"><a href={data.join_url!} target="_blank" rel="noopener noreferrer"><Video className="h-4 w-4" /> Join session</a></Button>
  ) : state === "missing" ? (
    <span className="text-xs text-on-dark-muted">Your therapist will send the link</span>
  ) : (
    <Button size="sm" disabled variant="outline" className="border-on-dark-subtle bg-transparent text-on-dark-muted">Link opens {JOIN_OPENS_MIN} minutes before</Button>
  );

  return (
    <div role="region" aria-label="Upcoming session" className="bg-navy text-on-dark">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        {collapsed ? (
          <p className="flex-1 text-sm">Next session in <span className="font-semibold tabular-nums">{countdown(start - now)}</span></p>
        ) : (
          <div className="flex-1 py-1">
            <p className="text-sm">Your session with <span className="font-semibold">{data.therapist_name ?? "your therapist"}</span> is {when} ({tzShort})</p>
            <p className="font-display text-xl tabular-nums text-gold-light" aria-live="off">{countdown(start - now)}</p>
          </div>
        )}
        {join}
        <button type="button" onClick={toggle} aria-label={collapsed ? "Expand reminder" : "Collapse reminder"} className="rounded p-1 text-on-dark-muted hover:text-on-dark" disabled={within24h} hidden={within24h}>
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
