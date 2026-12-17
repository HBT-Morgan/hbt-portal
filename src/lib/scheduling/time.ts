/** Timezone + slot helpers. Pure and client-safe (no libraries; Intl only). */

export type WeeklyHours = Record<string, [string, string][]>; // ISO weekday "1".."7"
export type Override = { date: string; hours: [string, string][] };

function parts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return o;
}

/** Minutes the zone is ahead of UTC at the given instant. */
export function tzOffsetMinutes(d: Date, tz: string) {
  const p = parts(d, tz);
  const asUtc = Date.UTC(+p["year"]!, +p["month"]! - 1, +p["day"]!, +p["hour"]! % 24, +p["minute"]!, +p["second"]!);
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** Local wall time (YYYY-MM-DD + HH:MM) in `tz` → UTC Date. */
export function zonedToUtc(ymd: string, hm: string, tz: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const [h, mi] = hm.split(":").map(Number);
  const guess = Date.UTC(y!, m! - 1, d!, h!, mi!);
  let t = guess - tzOffsetMinutes(new Date(guess), tz) * 60000;
  t = guess - tzOffsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}

export function ymdInTz(d: Date, tz: string) {
  const p = parts(d, tz);
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
}

export function addDaysYmd(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + n));
  return t.toISOString().slice(0, 10);
}

export function isoWeekday(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const w = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return w === 0 ? 7 : w;
}

export type SlotRules = {
  timezone: string;
  weekly: WeeklyHours;
  overrides: Override[];
  sessionMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxDaysOut: number;
};

/** Generates open slot start times (ISO) between from..to, honoring rules and busy intervals. */
export function generateSlots(rules: SlotRules, busy: { start: Date; end: Date }[], from: Date, to: Date, now = new Date()) {
  const earliest = now.getTime() + rules.minNoticeHours * 3600e3;
  const latest = now.getTime() + rules.maxDaysOut * 86400e3;
  const len = rules.sessionMinutes * 60e3;
  const buf = rules.bufferMinutes * 60e3;
  const out: string[] = [];
  const ov = new Map(rules.overrides.map((o) => [o.date, o.hours]));
  let day = ymdInTz(from, rules.timezone);
  const lastDay = ymdInTz(to, rules.timezone);
  for (let guard = 0; day <= lastDay && guard < 400; guard++, day = addDaysYmd(day, 1)) {
    const windows = ov.get(day) ?? rules.weekly[String(isoWeekday(day))] ?? [];
    for (const [a, b] of windows) {
      const ws = zonedToUtc(day, a, rules.timezone).getTime();
      const we = zonedToUtc(day, b, rules.timezone).getTime();
      for (let s = ws; s + len <= we; s += len + buf) {
        const e = s + len;
        if (s < earliest || s > latest || s < from.getTime() || s >= to.getTime()) continue;
        if (busy.some((x) => s < x.end.getTime() + buf && x.start.getTime() < e + buf)) continue;
        out.push(new Date(s).toISOString());
      }
    }
  }
  return out;
}

export function formatInTz(iso: string | Date, tz: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts }).format(new Date(iso));
}
