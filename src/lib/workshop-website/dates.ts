import { z } from 'zod';
import { dayNames, formatTime, type WorkshopSchedule } from '@/lib/workshop';
import { workshopToday } from '@/lib/workshops';
export const workshopSlug = z.string().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const publicWorkshopSchema = z.object({ name: z.string(), slug: workshopSlug, waitlist_url: z.string().url(), dates: z.array(z.object({ starts_on: z.string(), ends_on: z.string(), days: z.number(), start_time: z.string(), end_time: z.string(), timezone: z.string(), in_person_available: z.boolean(), virtual_available: z.boolean(), sold_out: z.boolean(), registration_open: z.boolean(), in_person_seats_left: z.number().nullable(), virtual_seats_left: z.number().nullable() })) });
export function publicDateLabel(d: WorkshopSchedule) {
  const start = new Date(`${d.starts_on}T12:00:00Z`), end = new Date(`${d.ends_on}T12:00:00Z`);
  const month = (v: Date) => v.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  const date = d.starts_on === d.ends_on ? `${month(start)} ${start.getUTCDate()}, ${start.getUTCFullYear()}` : start.getUTCFullYear() !== end.getUTCFullYear() ? `${month(start)} ${start.getUTCDate()}, ${start.getUTCFullYear()}–${month(end)} ${end.getUTCDate()}, ${end.getUTCFullYear()}` : `${month(start)} ${start.getUTCDate()}–${start.getUTCMonth() === end.getUTCMonth() ? '' : `${month(end)} `}${end.getUTCDate()}, ${end.getUTCFullYear()}`;
  const names = dayNames(d).map(n => n.slice(0, 3));
  const zone = ({ 'America/Chicago': 'CT', 'America/New_York': 'ET', 'America/Denver': 'MT', 'America/Los_Angeles': 'PT' } as Record<string, string>)[d.timezone ?? ''] ?? d.timezone ?? '';
  return `${date} · ${names[0]}${names.length > 1 ? `–${names[names.length - 1]}` : ''} · ${formatTime(d.start_time).replace(':00', '')}–${formatTime(d.end_time).replace(':00', '')} ${zone}`;
}
export function publicWorkshop(data: z.infer<typeof publicWorkshopSchema>) {
  return { name: data.name, slug: data.slug, enroll_url: data.slug === 'live-couples-workshop' ? 'https://portal.healingbrokentrust.com/workshop' : 'https://portal.healingbrokentrust.com/home', waitlist_url: data.waitlist_url.startsWith('https://') ? data.waitlist_url : 'https://healingbrokentrust.com/speak-with-someone-now', dates: data.dates.filter(d => d.starts_on > workshopToday(d.timezone)).map(({ in_person_seats_left, virtual_seats_left, ...d }) => {
    const unlimited = (d.in_person_available && in_person_seats_left === null) || (d.virtual_available && virtual_seats_left === null);
    const remaining = (d.in_person_available ? in_person_seats_left ?? 0 : 0) + (d.virtual_available ? virtual_seats_left ?? 0 : 0);
    const soldOut = d.sold_out || (!unlimited && remaining === 0);
    return { ...d, sold_out: soldOut, registration_open: d.registration_open && !soldOut, few_seats_left: !soldOut && !unlimited && remaining <= 5, label: publicDateLabel(d) };
  }) };
}
export function workshopSnippets(slug: string) {
  const script = '<script src="https://portal.healingbrokentrust.com/widget/workshop-dates.js" async></script>';
  return [
    { name: 'Date list', description: 'Shows upcoming dates; change data-variant to list or compact for a different layout.', code: `<div data-hbt-workshop-dates="${slug}" data-variant="chips"></div>\n${script}` },
    { name: 'Next date', description: 'Inserts the next date label, including in content added after the page loads.', code: `<span data-hbt-workshop-next="${slug}"></span>\n${script}` },
    { name: 'Next date days', description: 'Inserts the number of days for the next workshop date.', code: `<span data-hbt-workshop-days="${slug}"></span>\n${script}` },
    { name: 'Form date picker', description: 'Uses your form styling; sold-out and closed dates cannot be selected.', code: `<select data-hbt-workshop-select="${slug}" name="workshop_date"></select>\n${script}` },
    { name: 'Form date picker with readable label', description: 'Place both fields in the same form; add data-format="in-person" or "virtual" to filter dates.', code: `<select data-hbt-workshop-select="${slug}" name="workshop_date" data-format="in-person"></select>\n<input type="hidden" name="workshop_date_label" data-hbt-workshop-date-label>\n${script}` },
    { name: 'Refresh dynamic content', description: 'Fills newly added workshop elements without fetching the same dates again.', code: 'window.HBTWorkshopDates?.refresh();' },
  ];
}
