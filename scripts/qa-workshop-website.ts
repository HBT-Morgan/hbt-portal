import { supabaseAdmin as admin } from '../src/integrations/supabase/client.server';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const file = '/tmp/browser/workshop-dates/fixture.json';
async function cleanup(id: string) { const d = await admin.from('event_dates').delete().eq('event_id', id); if (d.error) throw d.error; const e = await admin.from('program_events').delete().eq('id', id); if (e.error) throw e.error; }
if (process.argv[2] === 'cleanup') { const d = JSON.parse(readFileSync(file, 'utf8')); await cleanup(d.id); if (d.emptyId) await cleanup(d.emptyId); console.log('Website workshop fixtures removed'); }
else {
 const { data: org, error: orgError } = await admin.from('organizations').select('id').eq('slug', 'healing-broken-trust').single(); if (!org || orgError) throw orgError ?? Error('HBT missing');
 const slug = `qa-website-${crypto.randomUUID().slice(0, 8)}`;
 const ev = await admin.from('program_events').insert({ org_id: org.id, title: 'QA website workshop', kind: 'workshop', slug, published: true, formats: 'both', price_full_cents: 12345, join_url: 'https://example.com/private-join', capacity_in_person: 3, capacity_virtual: 2 }).select('id').single(); if (ev.error || !ev.data) throw ev.error ?? Error('Fixture failed');
 const id = ev.data.id; mkdirSync('/tmp/browser/workshop-dates', { recursive: true }); writeFileSync(file, JSON.stringify({ id, slug }));
 let emptyId: string | null = null;
 try {
  const rows = [
   { starts_on: '2098-12-11', ends_on: '2098-12-12', days: 2 },
   { starts_on: '2098-12-18', ends_on: '2098-12-20', days: 3, sold_out: true },
   { starts_on: '2098-12-25', ends_on: '2098-12-26', days: 2, registration_closes_on: '2000-01-01' },
   { starts_on: '2099-01-02', ends_on: '2099-01-03', status: 'cancelled', days: 2 },
   { starts_on: '2000-01-01', ends_on: '2000-01-02', days: 2 },
  ];
  const dates = await admin.from('event_dates').insert(rows.map(d => ({ org_id: org.id, event_id: id, status: 'open', sold_out: false, note: 'PRIVATE QA note', start_time: '09:00', end_time: '18:00', timezone: 'America/Chicago', ...d }))); if (dates.error) throw dates.error;
  const allowed = 'https://heal.healingbrokentrust.com';
  async function request(origin: string, method = 'GET', s = slug) { return fetch(`http://localhost:8080/api/public/workshops/${s}`, { method, headers: { Origin: origin } }); }
  const r = await request(allowed); if (r.status !== 200) throw Error(`Endpoint status ${r.status}: ${await r.text()}`);
  const data = await r.json(); if (data.dates.length !== 3) throw Error('Future/cancelled filter failed');
  if (!data.dates[1].sold_out || data.dates[2].registration_open) throw Error('Availability incorrect');
  const keys = Object.keys(data.dates[0]).sort(); const expected = ['starts_on','ends_on','days','start_time','end_time','timezone','in_person_available','virtual_available','sold_out','registration_open','few_seats_left','label'].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) throw Error('Public projection keys wrong');
  const text = JSON.stringify(data); if (/12345|private-join|PRIVATE QA|price|attendee|user_id|org_id|note/.test(text)) throw Error('Private data leaked');
  if (r.headers.get('Access-Control-Allow-Origin') !== allowed || !r.headers.get('Cache-Control')?.includes('stale-while-revalidate=60')) throw Error('CORS/cache failed');
  if ((await request('https://not-allowed.example')).status !== 403 || (await request('')).status !== 403) throw Error('Origin gate failed');
  if ((await request(allowed,'OPTIONS')).status !== 204) throw Error('Preflight failed');
  await admin.from('program_events').update({ published: false }).eq('id', id);
  if ((await request(allowed)).status !== 404) throw Error('Unpublished workshop exposed');
  await admin.from('program_events').update({ published: true }).eq('id', id);
  const emptySlug = `${slug}-empty`;
  const empty = await admin.from('program_events').insert({ org_id: org.id, title: 'QA upcoming workshop', kind: 'workshop', slug: emptySlug, published: true }).select('id').single();
  if (empty.error || !empty.data) throw empty.error ?? Error('Empty fixture failed');
  emptyId = empty.data.id;
  const emptyResult = await request(allowed,'GET',emptySlug);
  if (emptyResult.status !== 200 || (await emptyResult.json()).dates.length !== 0) throw Error('No dates state failed');
  writeFileSync(file, JSON.stringify({ id, slug, emptyId, emptySlug }));
  console.log('PASS future-only projection, private fields, availability, CORS/preflight, unpublished exclusion, cache');
 } catch (e) { await cleanup(id); if (emptyId) await cleanup(emptyId); throw e; }
}
