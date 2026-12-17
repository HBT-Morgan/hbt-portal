/** Per-therapist session pricing: single price plus bundle sizes at a percentage off. Pure helpers, shared by UI and checkout. */
export type TherapistRate = { session_price_cents: number | null; bundle_sizes: number[] | null; bundle_discount_pct: number | null };
export type CreditOption = { qty: number; unitCents: number; totalCents: number; savingCents: number; discountPct: number };

export const DEFAULT_BUNDLE_SIZES = [5, 10, 15, 30];

/** Bundle unit price, rounded to the cent. */
export const bundleUnit = (priceCents: number, pct: number) => Math.round((priceCents * (100 - pct)) / 100);

export const isPurchasable = (t: TherapistRate & { active?: boolean }) => (t.active ?? true) && !!t.session_price_cents && t.session_price_cents > 0;

export function creditOptions(t: TherapistRate): CreditOption[] {
  const price = t.session_price_cents;
  if (!price || price <= 0) return [];
  const pct = Number(t.bundle_discount_pct ?? 0);
  const sizes = [...new Set((t.bundle_sizes ?? []).filter((n) => Number.isInteger(n) && n > 1 && n <= 100))].sort((a, b) => a - b);
  return [
    { qty: 1, unitCents: price, totalCents: price, savingCents: 0, discountPct: 0 },
    ...sizes.map((qty) => {
      const unitCents = bundleUnit(price, pct);
      return { qty, unitCents, totalCents: unitCents * qty, savingCents: (price - unitCents) * qty, discountPct: pct };
    }),
  ];
}

/** Exact offered option for `qty`, or null (only 1 or an enabled bundle size can be bought). */
export const quoteFor = (t: TherapistRate, qty: number) => creditOptions(t).find((o) => o.qty === qty) ?? null;

export const sessionLine = (qty: number, minutes: number, name: string) => `${qty} x ${minutes}-min session with ${name}`;
