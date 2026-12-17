/** Pure workshop rules shared by admin, member pages and QA. */
export type WorkshopFormats = "in_person" | "virtual" | "both";
export type Attendance = "in_person" | "virtual";
export const WORKSHOP_KINDS = ["workshop", "intensive"] as const;
export const FEATURED_WORKSHOP_SLUG = "live-couples-workshop";
export const AUDIENCES = { couples: "Couples", betrayed: "Betrayed", unfaithful: "Unfaithful", all: "All" } as const;

export type DateRules = {
  starts_on: string; ends_on: string; status: string; sold_out?: boolean | null;
  registration_opens_on?: string | null; registration_closes_on?: string | null;
  in_person_available?: boolean | null; virtual_available?: boolean | null;
  timezone?: string | null;
};

export function formatAllowed(formats: WorkshopFormats, d: DateRules, a: Attendance) {
  if (a === "in_person") return formats !== "virtual" && d.in_person_available !== false;
  return formats !== "in_person" && d.virtual_available !== false;
}

export function workshopToday(timezone?: string | null, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone || "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const ZONE_SHORT: Record<string, string> = { "America/Chicago": "CT", "America/New_York": "ET", "America/Denver": "MT", "America/Los_Angeles": "PT" };
export function zoneShort(timezone?: string | null) {
  const tz = timezone || "America/Chicago";
  return ZONE_SHORT[tz] ?? tz;
}

function shiftDay(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Last registration day, inclusive through 11:59 PM in the date's timezone. */
export function effectiveRegistrationClose(d: Pick<DateRules, "starts_on" | "registration_closes_on">) {
  if (d.registration_closes_on) return d.registration_closes_on;
  return shiftDay(d.starts_on, -2);
}

/** Admin date-editor copy: how long a date is still bookable. */
export function registrationCloseLabel(d: Pick<DateRules, "starts_on" | "registration_closes_on" | "timezone">) {
  const close = new Date(`${effectiveRegistrationClose(d)}T12:00:00Z`);
  const date = close.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  return `Registration open until ${date}, 11:59 PM ${zoneShort(d.timezone)} (${d.registration_closes_on ? "custom" : "default"})`;
}

/** One-line rule shown above the admin dates list. */
export function registrationRuleNote(timezone?: string | null) {
  return `Registration closes automatically at 11:59 PM ${zoneShort(timezone)} two days before each workshop starts. The day before, the date shows as "Registration closed". Once it starts, it's removed from the website and portal. Override a date's close time below if needed.`;
}

export type AdminDateStatus = { key: "cancelled" | "past" | "started" | "closed" | "opens_soon" | "open"; label: string };

/** Admin-only badge: where a date sits against the registration rule. */
export function adminDateStatus(d: DateRules, today = workshopToday(d.timezone)): AdminDateStatus {
  if (d.status === "cancelled") return { key: "cancelled", label: "Cancelled" };
  if ((d.ends_on || d.starts_on) < today) return { key: "past", label: "Past" };
  if (d.starts_on <= today) return { key: "started", label: "Started" };
  if (d.registration_opens_on && d.registration_opens_on > today) return { key: "opens_soon", label: "Opens soon" };
  if (effectiveRegistrationClose(d) < today) return { key: "closed", label: shiftDay(d.starts_on, -1) === today ? "Closed (day before)" : "Closed" };
  return { key: "open", label: "Open" };
}

/** Started and cancelled dates never appear among upcoming member dates. */
export function dateState(d: DateRules, today = workshopToday(d.timezone)): "hidden" | "open" | "full" | "not_yet" | "closed" {
  if (d.status === "cancelled" || d.status === "past" || d.starts_on <= today) return "hidden";
  if (d.status === "full" || d.sold_out) return "full";
  if (d.registration_opens_on && d.registration_opens_on > today) return "not_yet";
  if (effectiveRegistrationClose(d) < today) return "closed";
  return "open";
}

export function endDate(start: string, days: number) {
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(1, days) - 1);
  return d.toISOString().slice(0, 10);
}

export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

export function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function paidVia(r: { purchase_id?: string | null; source?: string | null }, viaProgram: boolean) {
  if (r.purchase_id || r.source === "stripe") return "Stripe";
  if (viaProgram) return "Program";
  if (r.source === "admin") return "Added by admin";
  return "Member request";
}
