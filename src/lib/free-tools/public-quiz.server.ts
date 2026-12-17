import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { QUIZZES, type QuizSlug } from './catalog';
import { scoreQuiz, questionsSchema } from './quiz';
type Admin = SupabaseClient<Database>;

/** Question text and option labels only. Option values/meanings (which reveal scoring) never leave the server;
 *  the widget answers by option index. Only the safety question's trigger options are exposed, to show the notice. */
export async function publicQuiz(admin: Admin, orgId: string, slug: string) {
  const quiz = QUIZZES.find((q) => q.slug === slug);
  if (!quiz) return null;
  const { data } = await admin.from('quiz_definitions').select('questions,is_placeholder').eq('org_id', orgId).eq('slug', slug).maybeSingle();
  if (!data || data.is_placeholder) return null;
  const parsed = questionsSchema.safeParse(data.questions);
  if (!parsed.success) return null;
  return {
    slug, title: quiz.title,
    questions: parsed.data.map((q) => ({ id: q.id, text: q.text, options: q.options.map((o) => o.label), ...(q.role === 'safety' ? { safety: q.options.flatMap((o, i) => (o.meaning === 'safety' ? [i] : [])) } : {}) })),
  };
}

/** Server-side scoring for every quiz intake. Answers may be option indexes (widget), values or labels (legacy forms).
 *  When every question is answered, the computed result/score/safety replace anything the client sent. */
export async function serverScoreIntake(admin: Admin, orgId: string, raw: Record<string, unknown>) {
  const slug = String(raw['quiz'] ?? '');
  if (!QUIZZES.some((q) => q.slug === slug)) return raw;
  const byIndex = raw['answer_format'] === 'index';
  const { data } = await admin.from('quiz_definitions').select('questions').eq('org_id', orgId).eq('slug', slug).maybeSingle();
  const parsed = data ? questionsSchema.safeParse(data.questions) : null;
  if (!parsed?.success) { if (byIndex) throw new Error('quiz'); return raw; }
  const values: Record<string, string> = {};
  for (const q of parsed.data) {
    const a = raw[q.id]; if (typeof a !== 'string' && typeof a !== 'number') continue;
    const s = String(a).trim();
    const o = byIndex ? (/^\d{1,2}$/.test(s) ? q.options[Number(s)] : undefined) : q.options.find((x) => x.value === s || x.label.toLowerCase() === s.toLowerCase());
    if (o) values[q.id] = o.value;
  }
  if (Object.keys(values).length !== parsed.data.length) { if (byIndex) throw new Error('answers'); return raw; }
  const scored = scoreQuiz(slug as QuizSlug, parsed.data, values);
  const out: Record<string, unknown> = { ...raw, ...scored.answers, quiz_result: scored.result, safety_concern: scored.safety_concern, answers_summary: scored.answers_summary.slice(0, 2000) };
  delete out['answer_format'];
  if (scored.score === null) delete out['quiz_score']; else out['quiz_score'] = scored.score;
  return out;
}
