/** Pure helpers for the member home page. Exported for QA. */


export type MemberState = "new" | "enrolled";
export const memberState = (ownedProgramCount: number): MemberState => (ownedProgramCount > 0 ? "enrolled" : "new");

/** "2d 3h 12m" / "3h 12m" / "12 min". */
export function homeCountdown(ms: number) {
  if (ms <= 0) return "Starting now";
  const d = Math.floor(ms / 86400e3), h = Math.floor((ms % 86400e3) / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(m, 1)} min`;
}

export const creditsWord = (n: number) => (n === 1 ? "session" : "sessions");
export const creditsHint = (n: number) =>
  n > 0 ? "Private sessions with your therapist. Book any time." : "Private sessions with an HBT therapist.";

export const initialOf = (firstName: string | null | undefined, email = "") => ((firstName?.trim() || email).charAt(0) || "?").toUpperCase();

export const todayLabel = (d = new Date()) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

type Ev = { id: string; title: string; next_starts_at: string | null; schedule_text: string | null; format: string | null };
/** Upcoming events with a future date first (soonest first), then undated ones in their admin order. */
export function upcomingEvents<T extends Ev>(events: T[], now = Date.now()): T[] {
  const dated = events.filter((e) => e.next_starts_at && new Date(e.next_starts_at).getTime() > now).sort((a, b) => +new Date(a.next_starts_at!) - +new Date(b.next_starts_at!));
  return [...dated, ...events.filter((e) => !dated.includes(e))];
}
