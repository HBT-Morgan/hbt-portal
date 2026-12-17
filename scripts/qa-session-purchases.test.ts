import { describe, expect, it, test } from 'vitest';
import { DEFAULT_PRICING } from '../src/lib/credits';
import { sessionWorkflowValues, sessionPurchaseOptions, checkoutUrl } from '../src/lib/session-purchase';
import { clampCredits, creditQuote, creditsForRefund, refundStatus, safeReturnPath, workshopPlans } from '../src/lib/stripe/pricing';

test('1 credit costs the single price $499', () => {
  expect(creditQuote(DEFAULT_PRICING, 1)).toMatchObject({ quantity: 1, unit: 49900, total: 49900, saving: 0 });
});
test('4 credits stay at $499 each', () => {
  expect(creditQuote(DEFAULT_PRICING, 4)).toMatchObject({ unit: 49900, total: 199600 });
});
test('5 credits cost $470 each = $2,350 and save $145', () => {
  expect(creditQuote(DEFAULT_PRICING, 5)).toMatchObject({ unit: 47000, total: 235000, saving: 14500 });
});
test('stepper is limited to 1–20 credits', () => {
  expect(clampCredits(0)).toBe(1);
  expect(clampCredits(25)).toBe(20);
  expect(creditQuote(DEFAULT_PRICING, 50).quantity).toBe(20);
});
test('pricing follows admin settings', () => {
  expect(creditQuote({ list_price_cents: 50000, pack_price_cents: 45000, pack_threshold: 3 }, 3)).toMatchObject({ unit: 45000, total: 135000 });
});
test('legacy GHL workflow examples follow pricing', () => {
  expect(sessionWorkflowValues(DEFAULT_PRICING)).toEqual([{ session_credits: 1, unit_price: 499 }, { session_credits: 5, unit_price: 470 }]);
});
test('partial refunds remove whole credits pro-rata by unit price', () => {
  expect(creditsForRefund(47000, 47000, 5)).toBe(1);
  expect(creditsForRefund(93999, 47000, 5)).toBe(1);
  expect(creditsForRefund(235000, 47000, 5)).toBe(5);
});
test('refund status', () => {
  expect(refundStatus(1000, 0)).toBe('paid');
  expect(refundStatus(1000, 400)).toBe('partially_refunded');
  expect(refundStatus(1000, 1000)).toBe('refunded');
});
test('workshop with no price hides the buy button', () => {
  expect(workshopPlans({ price_full_cents: null, installment_2_cents: 100, installment_3_cents: 100, installment_interval_days: 30 })).toEqual([]);
});
test('workshop plans list full, 2-pay and 3-pay', () => {
  const plans = workshopPlans({ price_full_cents: 299700, installment_2_cents: 154900, installment_3_cents: 104900, installment_interval_days: 30 });
  expect(plans.map((p) => [p.key, p.installments, p.total])).toEqual([['full', 1, 299700], ['pay2', 2, 309800], ['pay3', 3, 314700]]);
});
test('checkout return path is same-origin only', () => {
  expect(safeReturnPath('//evil.com')).toBe('/home');
  expect(safeReturnPath('https://evil.com')).toBe('/home');
  expect(safeReturnPath('/sessions?x=1')).toBe('/sessions');
});

describe('legacy GHL checkout (Stripe flag off)', () => {
  const p = { list_price_cents: 49900, pack_price_cents: 47000, pack_threshold: 5, checkout_url_single: 'https://ghl.example/one', checkout_url_pack: 'https://ghl.example/pack' };
  it('offers one session at $499 and a 5-pack at $470 each', () => {
    const [one, pack] = sessionPurchaseOptions(p);
    expect([one.totalCents, one.checkout]).toEqual([49900, 'https://ghl.example/one']);
    expect([pack.credits, pack.unitCents, pack.totalCents, pack.checkout]).toEqual([5, 47000, 235000, 'https://ghl.example/pack']);
  });
  it('prefills contact but never quantity', () => {
    const u = new URL(checkoutUrl('https://ghl.example/one?quantity=9', { email: 'a@b.co', first_name: 'A' }));
    expect(u.searchParams.get('email')).toBe('a@b.co');
    expect(u.searchParams.has('quantity')).toBe(false);
  });
});
