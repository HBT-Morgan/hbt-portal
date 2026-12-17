import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { periodContaining, rangePeriod, shiftPeriod, type Period } from "@/lib/payroll";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const DEFAULT_PAYROLL = { period_anchor: "2026-09-28", period_days: 14, timezone: "America/New_York", pay_no_shows: false, default_therapist_pct: 60 };

export function usePayrollSettings(orgId: string) {
  return useQuery({
    queryKey: ["payroll-settings", orgId],
    queryFn: async () => {
      const { data } = await supabase.from("payroll_settings").select("*").eq("org_id", orgId).maybeSingle();
      return data ?? { ...DEFAULT_PAYROLL, org_id: orgId, updated_at: "" };
    },
  });
}

type S = { period_anchor: string; period_days: number; timezone: string };

/** Current / previous bi-weekly period, or a custom range. */
export function usePeriod(s: S | undefined) {
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState<{ start: string; end: string } | null>(null);
  if (!s) return { period: null as Period | null, picker: null };
  const base = periodContaining(s.period_anchor, s.period_days, s.timezone);
  const period = custom ? rangePeriod(custom.start, custom.end, s.timezone) : shiftPeriod(base, s.period_days, offset, s.timezone);
  const picker = (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant={!custom && offset === 0 ? "default" : "outline"} onClick={() => { setCustom(null); setOffset(0); }}>Current</Button>
      <Button size="sm" variant={!custom && offset === -1 ? "default" : "outline"} onClick={() => { setCustom(null); setOffset(-1); }}>Previous</Button>
      {!custom && <Button size="sm" variant="ghost" onClick={() => setOffset(offset - 1)}>‹ Earlier</Button>}
      {!custom && offset < 0 && <Button size="sm" variant="ghost" onClick={() => setOffset(offset + 1)}>Later ›</Button>}
      <Button size="sm" variant={custom ? "default" : "outline"} onClick={() => setCustom(custom ?? { start: period.start, end: period.end })}>Custom</Button>
      {custom && (
        <span className="flex items-center gap-1 text-sm">
          <Input type="date" className="h-8 w-40" value={custom.start} onChange={(e) => e.target.value && setCustom({ ...custom, start: e.target.value })} />
          to
          <Input type="date" className="h-8 w-40" value={custom.end} onChange={(e) => e.target.value && setCustom({ ...custom, end: e.target.value })} />
        </span>
      )}
      <span className="text-sm text-muted-foreground">{fmt(period.start)} – {fmt(period.end)} ({s.timezone.replace(/_/g, " ")})</span>
    </div>
  );
  return { period, picker };
}

export const fmt = (ymd: string) => new Date(ymd + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
