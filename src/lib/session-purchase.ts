import type { Pricing } from './credits';
import { creditQuote } from './stripe/pricing';

/** Legacy GHL checkout links (used while Stripe checkout is switched off). */
export function sessionPurchaseOptions(p: Pricing) {
  return [
    { key: 'single', label: '1 session', credits: 1, unitCents: p.list_price_cents, totalCents: p.list_price_cents, savingCents: 0, checkout: p.checkout_url_single },
    { key: 'pack', label: `${p.pack_threshold}-session pack`, credits: p.pack_threshold, unitCents: p.pack_price_cents, totalCents: p.pack_price_cents * p.pack_threshold, savingCents: (p.list_price_cents - p.pack_price_cents) * p.pack_threshold, checkout: p.checkout_url_pack },
  ] as const;
}

export function checkoutUrl(base: string, contact: { email: string; first_name?: string | null; last_name?: string | null; phone?: string | null }) {
  const url = new URL(base);
  for (const field of ['email', 'first_name', 'last_name', 'phone'] as const) url.searchParams.set(field, contact[field] ?? '');
  url.searchParams.delete('quantity');
  return url.toString();
}

/**
 * Example payloads for the legacy GHL entitlement workflow (still supported for manual/GHL grants).
 * In-portal purchases go through Stripe Checkout; prices follow the same rule (pack price at/above the threshold).
 */
export function sessionWorkflowValues(p: Pricing) {
  return [1, p.pack_threshold].map((n) => {
    const q = creditQuote(p, n);
    return { session_credits: q.quantity, unit_price: q.unit / 100 };
  });
}
