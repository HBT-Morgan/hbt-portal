import { describe, expect, it } from 'vitest';
import { bundleUnit, creditOptions, quoteFor, sessionLine } from '../src/lib/therapist-pricing';

const brad = { session_price_cents: 47000, bundle_sizes: [5, 10, 15, 30], bundle_discount_pct: 5 };
const steph = { session_price_cents: 15000, bundle_sizes: [5, 10, 15, 30], bundle_discount_pct: 5 };

describe('per-therapist session pricing', () => {
  it('Brad bundles are 5% off $470, rounded to cents', () => {
    expect(creditOptions(brad).map((o) => [o.qty, o.totalCents])).toEqual([[1, 47000], [5, 223250], [10, 446500], [15, 669750], [30, 1339500]]);
    expect(quoteFor(brad, 5)?.unitCents).toBe(44650);
  });
  it('Stephanie 10-pack is $1,425', () => {
    expect(quoteFor(steph, 10)?.totalCents).toBe(142500);
    expect(quoteFor(steph, 1)?.totalCents).toBe(15000);
  });
  it('rounds odd discounts to the cent', () => {
    expect(bundleUnit(33333, 5)).toBe(31666);
  });
  it('only 1 or an enabled bundle size can be bought', () => {
    expect(quoteFor(brad, 3)).toBeNull();
    expect(quoteFor({ ...brad, bundle_sizes: [10] }, 5)).toBeNull();
  });
  it('a therapist without a price cannot be bought', () => {
    expect(creditOptions({ session_price_cents: null, bundle_sizes: [5], bundle_discount_pct: 5 })).toEqual([]);
  });
  it('checkout line wording', () => {
    expect(sessionLine(5, 90, 'Brad Robinson')).toBe('5 x 90-min session with Brad Robinson');
  });
});
