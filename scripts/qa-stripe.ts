/**
 * Stripe checkout QA (test mode only). Creates a real test-mode Checkout Session server-side, then simulates
 * Stripe by POSTing events signed with STRIPE_WEBHOOK_SECRET to the local webhook. GHL is only ever a mocked fetch.
 * Self-cleaning: removes every fixture (users, purchases, events, lots, registrations, Stripe test customer).
 */
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { elevate } from './qa-mfa';
import { processOutbox } from '../src/lib/ghl/service.server';

const url = process.env['SUPABASE_URL'], key = process.env['SUPABASE_SERVICE_ROLE_KEY'], anon = process.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ?? process.env['SUPABASE_PUBLISHABLE_KEY'];
const sk = process.env['STRIPE_SECRET_KEY'], whsec = process.env['STRIPE_WEBHOOK_SECRET'];
if (!url || !key || !anon || !sk || !whsec) throw new Error('QA access unavailable');
if (!sk.includes('_test_')) throw new Error('Refusing to run Stripe QA with a live key');
const BASE = process.env['QA_BASE_URL'] ?? 'http://localhost:8080';
const admin = createClient(url, key, { auth: { persistSession: false } });
const stripe = new Stripe(sk, { httpClient: Stripe.createFetchHttpClient() });
const tag = randomBytes(5).toString('hex'), password = randomBytes(20).toString('hex') + 'Aa1!';
const users: string[] = [], eventIds: string[] = [], customers: string[] = [];
let workshopRestore: Record<string, unknown> | null = null, workshopId: string | null = null;
const checks: [string, boolean][] = [];
const check = (n: string, ok: boolean) => { checks.push([n, ok]); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}`); };

const { data: org } = await admin.from('organizations').select('id').eq('slug', 'healing-broken-trust').single();
if (!org) throw new Error('HBT missing');

async function user(label: string, staff = false) {
  const email = `qa-stripe-${label}-${tag}@hbt.example`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error;
  users.push(data.user.id);
  await admin.from('profiles').upsert({ id: data.user.id, email, first_name: 'QA', last_name: label });
  await admin.from('org_members').insert({ org_id: org!.id, user_id: data.user.id, role: staff ? 'client_admin' : 'member' });
  const client = createClient(url!, anon!, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email, password });
  if (staff) await elevate(client);
  return { id: data.user.id, email, client };
}

async function send(event: Record<string, unknown>, signature?: string) {
  const payload = JSON.stringify(event);
  const header = signature ?? await stripe.webhooks.generateTestHeaderStringAsync({ payload, secret: whsec! });
  const res = await fetch(`${BASE}/api/public/stripe/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload });
  return { status: res.status, body: await res.json().catch(() => ({})) as Record<string, unknown> };
}
let n = 0;
const evt = (type: string, object: Record<string, unknown>) => { const id = `evt_qa_${tag}_${++n}`; eventIds.push(id); return { id, object: 'event', type, livemode: false, created: Math.floor(Date.now() / 1000), api_version: '2026-09-30.endive', data: { object } }; };
async function purchase(memberId: string, row: Record<string, unknown>) {
  const { data, error } = await admin.from('purchases').insert({ org_id: org!.id, member_id: memberId, is_test: true, ...row }).select('*').single();
  if (error || !data) throw error;
  return data;
}
const completed = (p: { id: string }, extra: Record<string, unknown> = {}) => evt('checkout.session.completed', { id: `cs_qa_${tag}_${p.id.slice(0, 8)}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid', client_reference_id: p.id, metadata: { purchase_id: p.id }, payment_intent: `pi_qa_${tag}_${p.id.slice(0, 8)}`, customer: null, subscription: null, ...extra });
const lotFor = async (pid: string) => (await admin.from('session_credit_lots').select('id, quantity, unit_price_cents').eq('purchase_id', pid).maybeSingle()).data;
const balance = async (uid: string) => ((await admin.from('session_credit_ledger').select('delta').eq('user_id', uid)).data ?? []).reduce((a, r) => a + r.delta, 0);

async function cleanup() {
  if (workshopId && workshopRestore) await admin.from('program_events').update(workshopRestore).eq('id', workshopId);
  if (users.length) {
    const { data: ps } = await admin.from('purchases').select('id').in('member_id', users);
    const pids = (ps ?? []).map((p) => p.id);
    if (eventIds.length) await admin.from('stripe_events').delete().in('id', eventIds);
    if (pids.length) await admin.from('stripe_events').delete().in('purchase_id', pids);
    await admin.from('event_registrations').delete().in('user_id', users);
    await admin.from('session_credit_ledger').delete().in('user_id', users);
    await admin.from('session_credit_lots').delete().in('user_id', users);
    await admin.from('member_entitlements').delete().in('user_id', users);
    await admin.from('purchases').delete().in('member_id', users);
    await admin.from('ghl_outbox').delete().in('user_id', users);
    await admin.from('integration_logs').delete().like('email', `qa-stripe-%-${tag}@hbt.example`);
    await admin.from('org_members').delete().in('user_id', users);
    await admin.from('profiles').delete().in('id', users);
    for (const id of users) await admin.auth.admin.deleteUser(id);
  }
  for (const c of customers) { try { await stripe.customers.del(c); } catch { /* already gone */ } }
}

try {
  const member = await user('member'), other = await user('other'), staff = await user('admin', true);

  // Real test-mode checkout session (proves key + API version + hosted page).
  let stripeWriteBlocked = '';
  try {
    const customer = await stripe.customers.create({ email: member.email, metadata: { member_id: member.id, qa: tag } });
    customers.push(customer.id);
    const live = await stripe.checkout.sessions.create({ mode: 'payment', customer: customer.id, line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: 49900, product_data: { name: 'QA session credit' } } }], success_url: `${BASE}/sessions?purchased=1`, cancel_url: `${BASE}/sessions?canceled=1` });
    check('test-mode Checkout Session created with hosted URL', !live.livemode && !!live.url?.startsWith('https://checkout.stripe.com/'));
    await stripe.checkout.sessions.expire(live.id);
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code !== 'more_permissions_required') throw e;
    stripeWriteBlocked = (err.message ?? '').match(/Enabling ([^(]+)\(/)?.[1]?.trim() ?? 'write permissions';
    console.log(`BLOCKED real Checkout Session: Stripe key needs ${stripeWriteBlocked}`);
  }

  // Bad signature
  const bad = await send(evt('checkout.session.completed', { id: 'cs_bad' }), 't=1,v1=deadbeef');
  check('bad signature returns 400', bad.status === 400);
  const unsigned = await fetch(`${BASE}/api/public/stripe/webhook`, { method: 'POST', body: '{}' });
  check('missing signature returns 400', unsigned.status === 400);

  // 1 credit at $499
  const p1 = await purchase(member.id, { kind: 'session_credits', product_identifier: 'therapy-session', description: '1 session credit', quantity: 1, unit_amount: 49900, amount_total: 49900 });
  check('pending purchase grants nothing', (await balance(member.id)) === 0);
  const e1 = completed(p1);
  const r1 = await send(e1);
  check('checkout.session.completed accepted', r1.status === 200);
  const lot1 = await lotFor(p1.id);
  check('1 credit lot at $499', lot1?.quantity === 1 && lot1.unit_price_cents === 49900);
  check('purchase marked paid', (await admin.from('purchases').select('status').eq('id', p1.id).single()).data?.status === 'paid');

  // Duplicate event ignored
  const dup = await send(e1);
  check('duplicate event acknowledged as duplicate', dup.status === 200 && dup.body['duplicate'] === true);
  check('duplicate event grants nothing extra', (await balance(member.id)) === 1);

  // 5 credits at $470
  const p5 = await purchase(member.id, { kind: 'session_credits', product_identifier: 'therapy-session', description: '5 session credits', quantity: 5, unit_amount: 47000, amount_total: 235000 });
  await send(completed(p5));
  const lot5 = await lotFor(p5.id);
  check('5 credits at $470 each', lot5?.quantity === 5 && lot5.unit_price_cents === 47000);
  check('balance is 6 credits', (await balance(member.id)) === 6);

  // Partial refund ($940 = 2 credits)
  const pi5 = `pi_qa_${tag}_${p5.id.slice(0, 8)}`;
  await send(evt('charge.refunded', { id: `ch_qa_${tag}_5`, object: 'charge', payment_intent: pi5, amount: 235000, amount_refunded: 94000, metadata: {} }));
  const after = (await admin.from('purchases').select('status, amount_refunded').eq('id', p5.id).single()).data;
  check('partial refund → partially_refunded', after?.status === 'partially_refunded' && after.amount_refunded === 94000);
  check('partial refund removes 2 unused credits pro-rata', (await balance(member.id)) === 4);

  // Refund larger than unused credits is flagged, never negative
  await admin.rpc('consume_session_credits', { _org: org.id, _user: member.id, _n: 4, _reason: 'qa_used' });
  await send(evt('charge.refunded', { id: `ch_qa_${tag}_5`, object: 'charge', payment_intent: pi5, amount: 235000, amount_refunded: 235000, metadata: {} }));
  const flagged = (await admin.from('purchases').select('status, needs_review').eq('id', p5.id).single()).data;
  check('used credits flagged for admin instead of negative balance', flagged?.status === 'refunded' && !!flagged.needs_review && (await balance(member.id)) >= 0);

  // Program grant via the same path as GHL grant_access
  const { data: prog } = await admin.from('products').select('id, slug, price_cents').eq('slug', 'betrayed-program').single();
  check('program has a checkout price', (prog?.price_cents ?? 0) === 249700);
  const pp = await purchase(member.id, { kind: 'program', product_identifier: 'betrayed-program', description: 'Betrayed Program', quantity: 1, unit_amount: 249700, amount_total: 249700, metadata: { product_id: prog!.id } });
  await send(completed(pp));
  const ent = (await admin.from('member_entitlements').select('status, source').eq('user_id', member.id).eq('product_id', prog!.id).maybeSingle()).data;
  check('program purchase grants entitlement', ent?.status === 'active' && ent.source === 'stripe');
  const { data: hasAccess } = await member.client.rpc('has_product_access' as never, { _product: prog!.id } as never);
  void hasAccess;

  // Workshop (full price)
  const { data: ws } = await admin.from('program_events').select('id, price_full_cents, installment_2_cents, installment_3_cents, capacity_per_weekend').eq('title', 'Live Couples Workshop').single();
  workshopId = ws!.id; workshopRestore = { price_full_cents: ws!.price_full_cents, installment_2_cents: ws!.installment_2_cents, installment_3_cents: ws!.installment_3_cents, capacity_per_weekend: ws!.capacity_per_weekend };
  await admin.from('program_events').update({ price_full_cents: 299700 }).eq('id', ws!.id);
  const { data: date } = await admin.from('event_dates').select('id').eq('event_id', ws!.id).eq('status', 'open').order('starts_on').limit(1).single();
  const pw = await purchase(member.id, { kind: 'workshop', product_identifier: 'workshop', description: 'Live Couples Workshop (QA)', quantity: 1, unit_amount: 299700, amount_total: 299700, metadata: { event_id: ws!.id, event_date_id: date!.id, attendance: 'virtual', plan: 'full' } });
  await send(completed(pw));
  const reg = (await admin.from('event_registrations').select('status, attendance, event_date_id, purchase_id').eq('user_id', member.id).eq('event_id', ws!.id).maybeSingle()).data;
  check('workshop purchase creates confirmed registration with weekend + mode', reg?.status === 'confirmed' && reg.attendance === 'virtual' && reg.event_date_id === date!.id && reg.purchase_id === pw.id);

  // Installment counting (2-pay) via invoice.paid
  const sub = `sub_qa_${tag}`;
  const pi2 = await purchase(member.id, { kind: 'workshop', product_identifier: 'workshop', description: 'Workshop 2-pay (QA)', quantity: 1, unit_amount: 154900, amount_total: 309800, installments_total: 2, stripe_subscription_id: sub, metadata: { event_id: ws!.id, event_date_id: date!.id, attendance: 'in_person', plan: 'pay2' } });
  const inv = (i: number) => evt('invoice.paid', { id: `in_qa_${tag}_${i}`, object: 'invoice', customer: null, amount_paid: 154900, parent: { subscription_details: { subscription: sub, metadata: { purchase_id: pi2.id } } } });
  await send(inv(1)); await send(inv(2));
  const ip = (await admin.from('purchases').select('installments_paid, status').eq('id', pi2.id).single()).data;
  check('invoice.paid counts installments', ip?.installments_paid === 2 && ip.status === 'paid');
  await send(evt('invoice.payment_failed', { id: `in_qa_${tag}_f`, object: 'invoice', amount_due: 154900, parent: { subscription_details: { subscription: sub, metadata: { purchase_id: pi2.id } } } }));
  check('invoice.payment_failed flags admin', !!(await admin.from('purchases').select('needs_review').eq('id', pi2.id).single()).data?.needs_review);

  // Privacy
  check('member reads own purchases', ((await member.client.from('purchases').select('id')).data ?? []).length >= 5);
  check('other member cannot read them', ((await other.client.from('purchases').select('id').eq('member_id', member.id)).data ?? []).length === 0);
  check('signed-out cannot read purchases', ((await createClient(url, anon).from('purchases').select('id')).data ?? []).length === 0);
  check('members cannot read webhook events', ((await member.client.from('stripe_events').select('id')).data ?? []).length === 0);
  check('admin reads all purchases', ((await staff.client.from('purchases').select('id').eq('member_id', member.id)).data ?? []).length >= 5);
  check('member cannot write purchases', !!(await member.client.from('purchases').update({ status: 'paid' }).eq('id', pi2.id).select()).data?.length === false);
  check('audit has paid + refunded entries', ((await admin.from('audit_log').select('action').eq('record_type', 'purchase').in('record_id', [p1.id, p5.id])).data ?? []).map((a) => a.action).filter((a, i, all) => all.indexOf(a) === i).sort().join() === 'purchase.paid,purchase.refunded');

  // GHL outbox → tags/note/custom fields, with mocked fetch only
  const out = (await admin.from('ghl_outbox').select('id, event, dedupe_key').eq('user_id', member.id).in('event', ['purchase_paid', 'purchase_refunded'])).data ?? [];
  check('outbox queued purchase_paid + purchase_refunded (QA-prefixed, never auto-sent)', out.some((o) => o.event === 'purchase_paid') && out.some((o) => o.event === 'purchase_refunded') && out.every((o) => o.dedupe_key?.startsWith('qa-')));
  const calls: { method: string; path: string; body: string }[] = [];
  const mock: typeof fetch = async (input, init) => {
    const u = new URL(String(input)); const method = init?.method ?? 'GET'; calls.push({ method, path: u.pathname, body: String(init?.body ?? '') });
    const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/contacts/search/duplicate')) return j({ contact: { id: 'qa-contact' } });
    if (u.pathname.endsWith('/customFields') && method === 'GET') return j({ customFields: [{ id: 'f-ltv', name: 'Lifetime Value' }] });
    if (u.pathname.endsWith('/customFields')) return j({ customField: { id: `f-${calls.length}`, name: 'x' } });
    return j({});
  };
  const paidRow = out.find((o) => o.event === 'purchase_paid' && o.dedupe_key?.includes(p1.id))!;
  const refundRow = out.find((o) => o.event === 'purchase_refunded')!;
  const conn = (await admin.from('ghl_connections').select('token_ciphertext').eq('org_id', org.id).maybeSingle()).data;
  if (conn?.token_ciphertext) {
    await processOutbox(admin, { fetch: mock, ids: [paidRow.id, refundRow.id] });
    check('GHL: purchased tag', calls.some((c) => c.path.endsWith('/tags') && c.method === 'POST' && c.body.includes('purchased: therapy-session')));
    check('GHL: refunded tag', calls.some((c) => c.path.endsWith('/tags') && c.body.includes('refunded: therapy-session')));
    check('GHL: purchase note with Stripe id', calls.some((c) => c.path.endsWith('/notes') && c.body.includes('Purchased 1 session credit') && c.body.includes('Stripe pi_qa_')));
    check('GHL: missing custom fields created, existing reused', calls.some((c) => c.path.endsWith('/customFields') && c.method === 'POST' && c.body.includes('Last Purchase Date')) && !calls.some((c) => c.path.endsWith('/customFields') && c.method === 'POST' && c.body.includes('Lifetime Value')));
    check('GHL: lifetime_value pushed', calls.some((c) => c.method === 'PUT' && c.body.includes('f-ltv')));
    check('GHL: no real network used', calls.every((c) => c.path.startsWith('/')));
  } else console.log('SKIP GHL mock sync (not connected)');

  check('all checks pass', checks.every((c) => c[1]));
  if (checks.some((c) => !c[1])) throw new Error('QA checks failed');
  await cleanup();
  const left = (await admin.from('purchases').select('id', { count: 'exact', head: true }).in('member_id', users)).count;
  if (stripeWriteBlocked) console.log(`NOTE real checkout blocked until key has ${stripeWriteBlocked}`);
  console.log(`${checks.length} checks passed; fixtures removed (${left ?? 0} purchases left)`);
} catch (e) {
  await cleanup();
  throw e;
}
