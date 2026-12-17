/** Payroll math. Money is integer cents everywhere. Client-safe. */
import { addDaysYmd, ymdInTz, zonedToUtc } from "@/lib/scheduling/time";

/** Therapist payout, rounded half-up to the cent; HBT share is the remainder. */
export function splitCents(priceCents: number, pct: number) {
  const pctH = Math.round(pct * 100); // hundredths of a percent, avoids float drift
  const payout = Math.floor((priceCents * pctH + 5000) / 10000);
  return { payout, hbt: priceCents - payout };
}

export type Period = { start: string; end: string; from: Date; to: Date }; // end inclusive (YYYY-MM-DD)

export function periodContaining(anchor: string, days: number, tz: string, at = new Date()): Period {
  const today = ymdInTz(at, tz);
  const diff = Math.floor((Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10)) - Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7) - 1, +anchor.slice(8, 10))) / 86400e3);
  const idx = Math.floor(diff / days);
  return rangePeriod(addDaysYmd(anchor, idx * days), addDaysYmd(anchor, idx * days + days - 1), tz);
}

export function shiftPeriod(p: Period, days: number, n: number, tz: string): Period {
  return rangePeriod(addDaysYmd(p.start, n * days), addDaysYmd(p.end, n * days), tz);
}

export function rangePeriod(start: string, end: string, tz: string): Period {
  return { start, end, from: zonedToUtc(start, "00:00", tz), to: zonedToUtc(addDaysYmd(end, 1), "00:00", tz) };
}

export type PayrollSession = {
  id: string;
  therapist_id: string | null;
  status: string;
  starts_at: string;
  session_price_cents: number | null;
  therapist_amount_cents: number | null;
  hbt_amount_cents: number | null;
  paid_payment_id: string | null;
  is_test: boolean;
};

export function isPayable(status: string, payNoShows: boolean) {
  return status === "completed" || (payNoShows && status === "no_show");
}

export function summarize(sessions: PayrollSession[], payNoShows: boolean) {
  const t = { completed: 0, noShows: 0, cancelled: 0, gross: 0, payout: 0, hbt: 0, paid: 0, unpaid: 0 };
  for (const s of sessions) {
    if (s.status === "completed") t.completed++;
    else if (s.status === "no_show") t.noShows++;
    else if (s.status === "cancelled") t.cancelled++;
    if (!isPayable(s.status, payNoShows)) continue;
    t.gross += s.session_price_cents ?? 0;
    t.payout += s.therapist_amount_cents ?? 0;
    t.hbt += s.hbt_amount_cents ?? 0;
    if (s.paid_payment_id) t.paid++; else t.unpaid++;
  }
  return t;
}

export const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function toCsv(rows: (string | number)[][]) {
  return rows.map((r) => r.map((c) => { const v = String(c); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\n");
}

export function downloadCsv(name: string, rows: (string | number)[][]) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
