import { describe, expect, it } from 'vitest';
import { publicDateLabel, publicWorkshop, publicWorkshopSchema } from '../src/lib/workshop-website/dates';
const date = { starts_on: '2026-12-11', ends_on: '2026-12-12', days: 2, start_time: '09:00:00', end_time: '18:00:00', timezone: 'America/Chicago', in_person_available: true, virtual_available: true, sold_out: false, registration_open: true, in_person_seats_left: 3, virtual_seats_left: 2 };
const workshop = (d = date) => publicWorkshop(publicWorkshopSchema.parse({ name: 'QA workshop', slug: 'live-couples-workshop', waitlist_url: 'https://healingbrokentrust.com/speak-with-someone-now', dates: [d], price: 500, attendee: 'private' }));
describe('public website workshop rules', () => {
  it('formats Dec 11–12 with the actual two-day hours and Central zone', () => { expect(publicDateLabel(date)).toBe('Dec 11–12, 2026 · Fri–Sat · 9 AM–6 PM CT'); });
  it('returns three days when a date is three days', () => { expect(workshop({ ...date, days: 3, ends_on: '2026-12-13' }).dates[0]?.days).toBe(3); });
  it('five remaining seats show few seats left', () => { expect(workshop().dates[0]?.few_seats_left).toBe(true); });
  it('six remaining seats do not show scarcity', () => { expect(workshop({ ...date, virtual_seats_left: 3 }).dates[0]?.few_seats_left).toBe(false); });
  it('an unlimited available format never shows false scarcity', () => { expect(workshop({ ...date, virtual_seats_left: null }).dates[0]?.few_seats_left).toBe(false); });
  it('zero total seats marks sold out and closes registration', () => { const d = workshop({ ...date, in_person_seats_left: 0, virtual_seats_left: 0 }).dates[0]; expect(d?.sold_out).toBe(true); expect(d?.registration_open).toBe(false); });
  it('sold-out and closed dates remain publicly visible but not open', () => { expect(workshop({ ...date, sold_out: true }).dates[0]?.registration_open).toBe(false); expect(workshop({ ...date, registration_open: false }).dates[0]?.registration_open).toBe(false); });
  it('projects away prices, private data and seat counts', () => { const w = workshop(); expect(w).not.toHaveProperty('price'); expect(w).not.toHaveProperty('attendee'); expect(w.dates[0]).not.toHaveProperty('in_person_seats_left'); expect(w.enroll_url).toBe('https://portal.healingbrokentrust.com/workshop'); });
});
