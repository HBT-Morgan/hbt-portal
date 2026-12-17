/** Per-date workshop schedule helpers. Day count and hours come from each event date, never hardcoded copy. */
export type WorkshopSchedule = { starts_on: string; ends_on: string; days?: number | null; start_time?: string | null; end_time?: string | null; timezone?: string | null };

export const workshopDays = (d: WorkshopSchedule | null | undefined) => (d?.days && d.days > 0 ? d.days : 2);
export const daysLabel = (d: WorkshopSchedule | null | undefined) => `${workshopDays(d)} days`;

export function formatTime(t: string | null | undefined) {
  const [h = 9, m = 0] = (t ?? "09:00").split(":").map(Number);
  const hour = ((h + 11) % 12) + 1;
  return `${hour}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export function tzAbbrev(d: WorkshopSchedule) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: d.timezone || "America/Chicago", timeZoneName: "short" })
      .formatToParts(new Date(`${d.starts_on}T12:00:00Z`)).find((p) => p.type === "timeZoneName");
    return part?.value ?? "";
  } catch { return ""; }
}

/** e.g. "9:00 AM–6:00 PM CST" */
export const hoursLabel = (d: WorkshopSchedule) => `${formatTime(d.start_time)}–${formatTime(d.end_time)} ${tzAbbrev(d)}`.trim();

/** Weekday names for each workshop day, e.g. ["Friday", "Saturday"]. */
export function dayNames(d: WorkshopSchedule) {
  const start = new Date(`${d.starts_on}T12:00:00Z`);
  return Array.from({ length: workshopDays(d) }, (_, i) => new Date(start.getTime() + i * 86400000).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }));
}

/** "Friday–Saturday" style span. */
export function daySpan(d: WorkshopSchedule) {
  const n = dayNames(d);
  return n.length > 1 ? `${n[0]}–${n[n.length - 1]}` : n[0] ?? "";
}

export const RECORDED_VERSION_COPY = "Includes the follow-along, pre-recorded version of the workshop you can work through at your own pace.";
export const SMALL_GROUPS_COPY = "Three weekly small groups (couples, betrayed, unfaithful), led by HBT therapists and coaches.";
