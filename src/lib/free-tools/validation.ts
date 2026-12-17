import { z } from 'zod';
import { normalizeUsPhone, PHONE_REQUIRED_MESSAGE } from '../phone';
import { QUIZZES, RESOURCES, RESOURCE_SLUG_ALIASES } from './catalog';
const small = z.string().trim().max(200);
const base = z.object({ form_type: z.enum(['template', 'quiz']), first_name: small, last_name: small, full_name: small, email: small.email().transform(e => e.toLowerCase()), source: z.literal('free-tools'), page_url: small.url().refine(v => v.startsWith('https://')), submitted_at: small.datetime({ offset: true }), phone: z.string().trim().max(20).transform((v, ctx) => { const n = normalizeUsPhone(v); if (!n) { ctx.addIssue({ code: 'custom', message: PHONE_REQUIRED_MESSAGE }); return z.NEVER; } return n; }), sms_optin: z.boolean().optional(), lead_magnet: small.optional(), lead_magnet_name: small.optional(), quiz: small.optional(), quiz_name: small.optional(), quiz_result: small.optional(), quiz_score: z.number().int().min(0).max(24).optional(), safety_concern: z.boolean().optional(), answers_summary: z.string().trim().max(2000).optional(), is_test: z.boolean().optional() });
export function emotionalBand(score: number) { return score <= 7 ? 'few-signs' : score <= 15 ? 'some-signs' : 'many-signs'; }
export function conflictPattern(q1: string, q2: string): string | undefined {
  const kind = (v: string) => /head on|pursu|confront|address|talk.*out/i.test(v) ? 'pursue' : /run|withdraw|avoid|shut|walk away/i.test(v) ? 'withdraw' : undefined;
  const a = kind(q1), b = kind(q2); return a && b ? `${a}-${b}` : undefined;
}
export function validateIntake(input: unknown, opts: { serverScored?: boolean } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid JSON');
  const raw = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  const p = base.parse(raw);
  const attribution: Record<string, string> = {};
  for (const key of ['utm_source','utm_medium','utm_campaign','utm_term','utm_content','gclid','fbclid','gbraid','wbraid','fbp','fbc']) if (raw[key] !== undefined) attribution[key] = small.parse(raw[key]);
  attribution['page_url'] = p.page_url; attribution['submitted_at'] = p.submitted_at;
  const answers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) if (/^q[1-9]\d{0,2}$/.test(key)) answers[key] = z.string().trim().max(2000).parse(value);
  if (Object.keys(answers).length > 100) throw new Error('Too many answers');
  let slug: string; let result: string | undefined; let deprecatedSlug: string | undefined;
  if (p.form_type === 'template') {
    const requested = String(p.lead_magnet ?? '');
    const mapped = RESOURCE_SLUG_ALIASES[requested];
    if (mapped) deprecatedSlug = requested;
    slug = mapped ?? requested;
    if (!RESOURCES.some(r => r.slug === slug)) throw new Error('Unknown resource');
  } else {
    const quiz = QUIZZES.find(q => q.slug === p.quiz);
    if (!quiz) throw new Error('Unknown quiz');
    slug = quiz.slug;
    if (!quiz.outcomes.some(o => o === p.quiz_result)) throw new Error('Unknown quiz result');
    result = p.quiz_result;
    if (slug === 'emotional-affair-quiz' && (p.quiz_score === undefined || emotionalBand(p.quiz_score) !== result)) throw new Error('Quiz score and result do not match');
    if (!opts.serverScored && slug === 'communication-quiz' && (!answers['q1'] || !answers['q2'] || conflictPattern(answers['q1'], answers['q2']) !== result)) throw new Error('Conflict answers and result do not match');
  }
  return { ...p, slug, result, deprecatedSlug, answers, attribution, original: { ...p, ...attribution, ...answers } };
}
export type Intake = ReturnType<typeof validateIntake>;
