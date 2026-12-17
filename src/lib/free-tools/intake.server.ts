import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { FREE_TOOLS_ORIGINS, PORTAL_ORIGIN } from './catalog';
import { validateIntake } from './validation';
import { ensureSelfServeMember } from '@/lib/signup.server';
import { getHbtOrgId, enqueue } from '@/lib/ghl/service.server';
import { PHONE_REQUIRED_MESSAGE } from '@/lib/phone';
import { sha256 } from '@/lib/security.server';
type Admin = SupabaseClient<Database>;
export async function handleIntake(request: Request, admin: Admin) {
  const origin = request.headers.get('origin') ?? '';
  const headers = { 'Access-Control-Allow-Origin': origin || 'null', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  try {
    const orgId = await getHbtOrgId(admin);
    const { data: settings } = await admin.from('free_tools_settings').select('allowed_origins').eq('org_id', orgId).maybeSingle();
    if (!(settings?.allowed_origins ?? FREE_TOOLS_ORIGINS).includes(origin)) {
      headers['Access-Control-Allow-Origin'] = 'null';
      return response({ error: 'Origin not allowed' }, 403);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);
    if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return response({ error: 'JSON required' }, 400);
    if (Number(request.headers.get('content-length') ?? 0) > 128 * 1024) return response({ error: 'Payload too large' }, 400);
    // Stream with a hard cap rather than trusting Content-Length.
    const reader = request.body?.getReader();
    if (!reader) return response({ error: 'JSON required' }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) { const r = await reader.read(); if (r.done) break; size += r.value.byteLength; if (size > 128 * 1024) { await reader.cancel(); return response({ error: 'Payload too large' }, 400); } chunks.push(r.value); }
    const bytes = new Uint8Array(size); let offset = 0; for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
    let p;
    try {
      let raw = JSON.parse(new TextDecoder().decode(bytes)); let serverScored = false;
      // Quizzes are scored on the server from the answers; any client-sent result is overridden.
      if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.form_type === 'quiz') { const { serverScoreIntake } = await import('./public-quiz.server'); const scored = await serverScoreIntake(admin, orgId, raw); serverScored = scored !== raw; raw = scored; }
      p = validateIntake(raw, { serverScored });
    } catch (e) {
      const phoneIssue = e instanceof Error && e.message.includes(PHONE_REQUIRED_MESSAGE);
      return response({ error: phoneIssue ? PHONE_REQUIRED_MESSAGE : 'Invalid Free Tools submission' }, 400);
    }
    // Test submissions are validated only: no account, claim, outbox, email or GHL side effects.
    if (p.is_test) return response({ status: 'test_ok', slug: p.slug, result: p.result ?? null, deprecated_slug: p.deprecatedSlug ?? null, would_redirect_to: `${PORTAL_ORIGIN}${p.form_type === 'template' ? '/resources' : '/results'}/${p.slug}` });
    if (p.deprecatedSlug) { const { logIntegration } = await import('@/lib/ghl/service.server'); await logIntegration(admin, { org_id: orgId, direction: 'inbound', type: 'free_tools_intake', status: 'success', error: `Warning: deprecated resource slug "${p.deprecatedSlug}" received; mapped to "${p.slug}". Update the website form.` }); }
    const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const [ipKey, emailKey] = await Promise.all([sha256(`ft-ip:${ip}`), sha256(`ft-email:${p.email}`)]);
    const [ipRate, emailRate] = await Promise.all([
      admin.rpc('hit_rate_limit', { _key: `ft-ip:${ipKey}`, _limit: 5, _window_seconds: 60 }),
      admin.rpc('hit_rate_limit', { _key: `ft-email:${emailKey}`, _limit: 10, _window_seconds: 86400 }),
    ]);
    if (ipRate.data !== true || emailRate.data !== true) return response({ error: 'Too many requests. Try again later.' }, 429);
    const { data: existing, error: lookupError } = await admin.rpc('free_tool_auth_lookup', { _email: p.email });
    if (lookupError) throw new Error('lookup');
    let userId: string | null = existing; let created = false;
    if (!userId) {
      const u = await admin.auth.admin.createUser({ email: p.email, email_confirm: true, user_metadata: { first_name: p.first_name, last_name: p.last_name, phone: p.phone } });
      if (u.data.user) { userId = u.data.user.id; created = true; }
      else if (/already|registered|exists/i.test(u.error?.message ?? '')) { const race = await admin.rpc('free_tool_auth_lookup', { _email: p.email }); userId = race.data; }
    }
    if (!userId) throw new Error('provision');
    const staff = await admin.rpc('free_tool_staff_account', { _uid: userId });
    if (staff.error) throw new Error('staff');
    // Never turn a partner-only account into a member through a public form.
    const sourceTag = p.form_type === 'template' ? 'source: free tools' : 'source: quiz';
    if (!staff.data && !(await ensureSelfServeMember(admin, orgId, userId, sourceTag))) {
      // Existing account: tag the GHL contact with this source; details come from the portal profile, never this form.
      const { queueContactSync } = await import('@/lib/ghl/service.server');
      await queueContactSync(admin, orgId, userId, sourceTag);
    }
    if (created) {
      const patch = await admin.from('profiles').update({ sms_optin: p.sms_optin ?? false, sms_optin_at: p.sms_optin ? new Date().toISOString() : null, sms_consent_page_url: p.page_url, source: 'free-tools', phone: p.phone }).eq('id', userId);
      if (patch.error) throw new Error('profile');
      await enqueue(admin, orgId, userId, 'portal_account_activated', {}, `activated:${userId}`);
    }
    // Existing identity details are not overwritten by an unauthenticated sender.
    const destinationPath = `${p.form_type === 'template' ? '/resources' : '/results'}/${p.slug}?welcome=1`;
    const destination = PORTAL_ORIGIN + destinationPath;
    const saved = p.form_type === 'template'
      ? await admin.from('resource_access').upsert({ org_id: orgId, user_id: userId, resource_slug: p.slug, source: 'free-tools' }, { onConflict: 'user_id,resource_slug' })
      : await admin.from('quiz_submissions').insert({ org_id: orgId, user_id: userId, quiz_slug: p.slug, result_key: p.result ?? '', score: p.quiz_score ?? null, answers: p.answers, answers_summary: p.answers_summary ?? '', safety_concern: p.safety_concern ?? false, attribution: p.attribution });
    if (saved.error) throw new Error('save');
    // One opt-in unlocks all five guides; the chosen slug keeps source 'free-tools' for attribution.
    const bundle = await admin.rpc('grant_all_free_resources', { _org: orgId, _user: userId, _source: `bundle:${p.slug}` });
    if (bundle.error) throw new Error('bundle');
    const consent = await admin.from('free_tools_consents').insert({ org_id: orgId, user_id: userId, phone: p.phone || null, sms_optin: p.sms_optin ?? false, sms_optin_at: p.sms_optin ? new Date().toISOString() : null, page_url: p.page_url });
    if (consent.error) throw new Error('consent');
    const delivery = await admin.from('free_tools_deliveries').insert({ org_id: orgId, user_id: userId, payload: { ...p.original, portal_account_status: created ? 'created' : 'existing' } as NonNullable<Json>, destination, send_email: !created && !staff.data }).select('id').single();
    if (delivery.error) throw new Error('delivery');
    const queue = await admin.rpc('enqueue_ghl_event', { _org: orgId, _user: userId, _event: 'free_tools_delivery', _payload: { delivery_id: delivery.data.id }, _dedupe: `free-delivery:${delivery.data.id}` });
    if (queue.error) throw new Error('queue');
    await enqueue(admin, orgId, userId, 'free_tool_claimed', { slug: p.slug, result: p.result ?? '', item_tag: p.form_type === 'template' ? `free tool: ${p.slug}` : `quiz: ${p.slug} ${p.result}` }, `free-claim:${delivery.data.id}`);
    const { audit } = await import('@/lib/security.server');
    await audit(admin, { actorId: userId, action: 'free_tool.intake' });
    if (created) {
      const link = await admin.auth.admin.generateLink({ type: 'magiclink', email: p.email, options: { redirectTo: destination } });
      if (link.error || !link.data.properties?.action_link) throw new Error('link');
      return response({ status: 'created', login_url: link.data.properties.action_link, redirect_url: destination });
    }
    return response({ status: 'existing', redirect_url: `${PORTAL_ORIGIN}/?next=${encodeURIComponent(destinationPath)}${staff.data ? '' : '&sent=1'}` });
  } catch { return response({ error: 'Unable to save your submission. Please try again.' }, 500); }
}

/** Durable outbox work; no PII or answers enter activity/audit logs. Injectable effects for QA. */
export async function deliverFreeTools(admin: Admin, id: string, effects?: { sendEmail?: (email: string, destination: string) => Promise<void>; fetch?: typeof fetch }) {
  const { data: d } = await admin.from('free_tools_deliveries').select('*').eq('id', id).maybeSingle();
  if (!d || d.status === 'done' || d.status === 'expired') return;
  const { data: p } = await admin.from('profiles').select('email').eq('id', d.user_id).single();
  if (!p) throw new Error('Delivery recipient unavailable');
  if (/^qa-.*@hbt\.example$/.test(p.email) && !effects) return;
  if (d.send_email && !d.email_sent) {
    const staff = await admin.rpc('free_tool_staff_account', { _uid: d.user_id });
    if (staff.error) throw new Error('Delivery role unavailable');
    if (!staff.data) {
      if (effects?.sendEmail) await effects.sendEmail(p.email, d.destination);
      else {
        // Native Auth delivery uses the existing branded magic-link email hook.
        const r = await admin.auth.signInWithOtp({ email: p.email, options: { shouldCreateUser: false, emailRedirectTo: d.destination } });
        if (r.error) throw new Error('Secure email delivery failed');
      }
    }
    const savedEmail = await admin.from('free_tools_deliveries').update({ email_sent: true }).eq('id', id);
    if (savedEmail.error) throw new Error('Delivery state unavailable');
  }
  if (!d.webhook_sent) {
    const { data: s } = await admin.from('free_tools_settings').select('webhook_url').eq('org_id', d.org_id).maybeSingle();
    if (s?.webhook_url) {
      const r = await (effects?.fetch ?? fetch)(s.webhook_url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `free-tools-${id}` }, body: JSON.stringify(d.payload), redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('Free Tools webhook delivery failed');
    }
    const savedWebhook = await admin.from('free_tools_deliveries').update({ webhook_sent: true }).eq('id', id);
    if (savedWebhook.error) throw new Error('Delivery state unavailable');
  }
  const done = await admin.from('free_tools_deliveries').update({ status: 'done', payload: {} }).eq('id', id);
  if (done.error) throw new Error('Delivery state unavailable');
}
