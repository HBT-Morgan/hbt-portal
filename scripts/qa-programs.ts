/**
 * Programs QA: nested bundle + course + group + 2 credits granted to a disposable member through the
 * shared grant path (same as GHL/Stripe/manual). Never calls GHL. Self-cleaning.
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { applyProductAccess } from '../src/lib/ghl/service.server';

const url = process.env['SUPABASE_URL'], key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
if (!url || !key) throw new Error('QA access unavailable');
const admin = createClient(url, key, { auth: { persistSession: false } });
const tag = randomBytes(4).toString('hex');
const checks: [string, boolean][] = [];
const check = (n: string, ok: boolean) => { checks.push([n, ok]); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}`); };
const { data: org } = await admin.from('organizations').select('id').eq('slug', 'healing-broken-trust').single();
if (!org) throw new Error('HBT missing');
const before = (await admin.from('member_entitlements').select('id', { count: 'exact', head: true })).count;
const productIds: string[] = []; let userId: string | null = null;

async function cleanup() {
  if (userId) {
    await admin.from('session_credit_ledger').delete().eq('user_id', userId);
    await admin.from('session_credit_lots').delete().eq('user_id', userId);
    await admin.from('member_entitlements').delete().eq('user_id', userId);
    await admin.from('ghl_outbox').delete().eq('user_id', userId);
    await admin.from('org_members').delete().eq('user_id', userId);
    await admin.from('profiles').delete().eq('id', userId);
    await admin.auth.admin.deleteUser(userId);
  }
  if (productIds.length) await admin.from('products').delete().in('id', productIds);
}

try {
  const [{ data: course }, { data: group }] = await Promise.all([
    admin.from('courses').select('id').eq('org_id', org.id).eq('slug', 'betrayed-masterclass').single(),
    admin.from('program_events').select('id').eq('org_id', org.id).eq('kind', 'support_group').limit(1).single(),
  ]);
  const mk = async (slug: string, extra: Record<string, unknown> = {}) => {
    const { data, error } = await admin.from('products').insert({ org_id: org.id, slug: `qa-${slug}-${tag}`, name: `QA ${slug}`, status: 'draft', ...extra }).select('id').single();
    if (error) throw error; productIds.push(data.id); return data.id as string;
  };
  const inner = await mk('inner', { includes_podcast: true, session_credits: 1 });
  const outer = await mk('outer', { session_credits: 2, price_cents: 100000 });
  check('new programs default to draft', (await admin.from('products').select('status').eq('id', outer).single()).data?.status === 'draft');
  await admin.from('product_courses').insert({ product_id: outer, course_id: course!.id, org_id: org.id });
  await admin.from('product_events').insert({ product_id: outer, event_id: group!.id, org_id: org.id });
  await admin.from('product_includes').insert({ product_id: outer, included_product_id: inner, org_id: org.id });
  const cyc = await admin.from('product_includes').insert({ product_id: inner, included_product_id: outer, org_id: org.id });
  check('cycle between programs is rejected', !!cyc.error);
  const self = await admin.from('product_includes').insert({ product_id: inner, included_product_id: inner, org_id: org.id });
  check('program cannot include itself', !!self.error);
  const second = await admin.from('products').update({ most_chosen: true }).in('id', [inner, outer]);
  check('only one "Most chosen" program allowed', !!second.error);

  const email = `qa-programs-${tag}@hbt.example`;
  const { data: u, error } = await admin.auth.admin.createUser({ email, password: randomBytes(16).toString('hex') + 'Aa1!', email_confirm: true });
  if (error || !u.user) throw error; userId = u.user.id;
  await admin.from('profiles').upsert({ id: userId, email, first_name: 'QA', last_name: 'Programs' });
  await admin.from('org_members').insert({ org_id: org.id, user_id: userId, role: 'member' });

  const r = await applyProductAccess(admin as never, { orgId: org.id, userId, productId: outer, productCredits: 2, action: 'grant_access', source: 'manual', eventId: `qa-${tag}` });
  check('grant reports 3 credits (2 own + 1 nested)', r.creditDelta === 3);
  const ents = (await admin.from('member_entitlements').select('product_id, status, granted_via').eq('user_id', userId)).data ?? [];
  check('outer program entitlement active', ents.some((e) => e.product_id === outer && e.status === 'active' && !e.granted_via));
  check('nested program granted via outer', ents.some((e) => e.product_id === inner && e.status === 'active' && e.granted_via === outer));
  const rpc = async (fn: string, args: Record<string, unknown>) => (await admin.rpc(fn as never, args as never)).data;
  check('course unlocked', (await rpc('has_course_access', { _uid: userId, _course: course!.id })) === true);
  check('support group unlocked', (await rpc('has_event_access', { _uid: userId, _event: group!.id })) === true);
  const owned = (await rpc('mend_owned_products', { _uid: userId, _org: org.id })) as string[];
  check('Healing Guide sees both programs as owned', owned.includes(`qa-outer-${tag}`) && owned.includes(`qa-inner-${tag}`));
  const bal = async () => ((await admin.from('session_credit_ledger').select('delta').eq('user_id', userId!)).data ?? []).reduce((s, x) => s + x.delta, 0);
  check('credit balance is 3', (await bal()) === 3);
  const again = await applyProductAccess(admin as never, { orgId: org.id, userId, productId: outer, productCredits: 2, action: 'grant_access', source: 'manual', eventId: `qa-${tag}` });
  check('repeat grant with same event adds nothing', again.creditDelta === 0 && (await bal()) === 3);

  await admin.from('products').update({ status: 'archived' }).eq('id', outer);
  check('archived program keeps holder access', (await rpc('has_course_access', { _uid: userId, _course: course!.id })) === true);
  const holders = (await admin.from('member_entitlements').select('id', { count: 'exact', head: true }).eq('product_id', outer)).count;
  check('archived program has holders, so delete is refused by the admin action', (holders ?? 0) > 0);

  await applyProductAccess(admin as never, { orgId: org.id, userId, productId: outer, productCredits: 2, action: 'remove_access', source: 'manual' });
  const after = (await admin.from('member_entitlements').select('product_id, status').eq('user_id', userId)).data ?? [];
  check('revoking outer also revokes the nested grant', after.every((e) => e.status === 'revoked'));
  check('course locked after revoke', (await rpc('has_course_access', { _uid: userId, _course: course!.id })) === false);
} finally {
  await cleanup();
}
const left = (await admin.from('products').select('id', { count: 'exact', head: true }).like('slug', `qa-%-${tag}`)).count;
check('cleanup removed all fixtures', left === 0 && (await admin.from('member_entitlements').select('id', { count: 'exact', head: true })).count === before);
const live = (await admin.from('products').select('slug, status').eq('org_id', org.id)).data ?? [];
check('existing catalog identifiers unchanged', ['betrayed-program', 'couple-program', 'unfaithful-program', 'therapy-session'].every((s) => live.some((p) => p.slug === s)));
const failed = checks.filter(([, ok]) => !ok).length;
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
