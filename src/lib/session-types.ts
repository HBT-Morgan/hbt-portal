/** Per-therapist session types: labels and price options. Pure helpers shared by UI, checkout and QA. */
import { creditOptions, type CreditOption } from "@/lib/therapist-pricing";

export type SessionType = {
  id: string; therapist_id: string; name: string; slug: string; minutes: number; price_cents: number | null; price_confirmed: boolean;
  bundle_sizes: number[]; bundle_discount_pct: number | string; ghl_calendar_id: string | null; booking_mode: "self_serve" | "team_scheduled" | string;
  sold_separately: boolean; active: boolean; is_standard: boolean; ghl_calendar_auto?: boolean; ghl_calendar_error?: string | null; sort: number;
};

/** "90 min" / "3 hours" / "6 hours" / "1 hour 30 min". */
export function lengthLabel(minutes: number) {
  if (minutes < 60 || minutes % 30 !== 0 || (minutes < 120 && minutes % 60 !== 0)) return `${minutes} min`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
  return `${Math.floor(minutes / 60)} hours ${minutes % 60} min`;
}

/** Name in a sentence: "Standard session" → "Standard session(s)", others keep their title ("Betrayed Trauma Session(s)"). */
export function typeNoun(name: string, n: number) {
  const base = name.trim();
  if (n === 1) return base;
  return /session$/i.test(base) ? `${base}s` : /intensive/i.test(base) ? base.replace(/Intensive/i, (m) => `${m}s`) : `${base} sessions`;
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

/** "1 Betrayed Trauma Session with Brad (3 hours)", "2 Standard sessions with Brad (90 min each)". */
export function typedSessionsLabel(n: number, typeName: string, therapist: string, minutes: number) {
  return `${n} ${typeNoun(typeName, n)} with ${firstName(therapist)} (${lengthLabel(minutes)}${n === 1 ? "" : " each"})`;
}

/** Stripe line: "{n} x {type name} with {therapist} ({minutes} min)". */
export const typedSessionLine = (n: number, typeName: string, therapist: string, minutes: number) => `${n} x ${typeName} with ${therapist} (${minutes} min)`;

export const typeOptions = (t: Pick<SessionType, "price_cents" | "bundle_sizes" | "bundle_discount_pct">): CreditOption[] =>
  creditOptions({ session_price_cents: t.price_cents, bundle_sizes: t.bundle_sizes, bundle_discount_pct: Number(t.bundle_discount_pct) });

export const typeQuote = (t: Pick<SessionType, "price_cents" | "bundle_sizes" | "bundle_discount_pct">, qty: number) => typeOptions(t).find((o) => o.qty === qty) ?? null;

/** Only active, separately sold types with a price can be bought. */
export const typeBuyable = (t: Pick<SessionType, "active" | "sold_separately" | "price_cents">) => t.active && t.sold_separately && !!t.price_cents && t.price_cents > 0;

/** Even split of a paid price across N appointments, remainder on the first (cents). */
export function splitPrice(totalCents: number, n: number) {
  const share = Math.floor(totalCents / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? totalCents - share * (n - 1) : share));
}

/** Booking state for a typed balance: book online, team schedules, or calendar not ready. */
export function bookingState(t: { booking_mode: string | null; has_calendar: boolean | null }) {
  if (t.booking_mode === "team_scheduled") return "team" as const;
  if (!t.has_calendar) return "soon" as const;
  return "book" as const;
}
export const TEAM_MESSAGE = "Our team will contact you to schedule.";
export const SOON_MESSAGE = "Booking opens soon, we'll contact you.";
