import { z } from 'zod';
import { emotionalBand } from './validation';
import type { QuizSlug } from './catalog';
const optionSchema = z.object({ value: z.string().min(1).max(100), label: z.string().min(1).max(1000), meaning: z.enum(['true','false','pursue','withdraw','safety','none']) });
export const questionsSchema = z.array(z.object({ id: z.string().regex(/^q[1-9]\d{0,2}$/), text: z.string().min(1).max(2000), role: z.enum(['score','self','spouse','safety','other']), options: z.array(optionSchema).min(2).max(10) })).min(3).max(100);
export type QuizQuestion = z.infer<typeof questionsSchema>[number];
export const SMS_CONSENT = 'Yes, text me about my results and Healing Broken Trust programs. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to get your results.';
export const QUIZ_SAFETY_NOTICE = 'Your safety comes first. If you are in danger right now, call 911. The National Domestic Violence Hotline is free, confidential, and available 24/7. Call 1-800-799-7233 or text START to 88788.';
export const quizContactSchema = z.object({phone:z.string().trim().regex(/^(\d{10})?$/, 'Enter a 10-digit US phone number').default(''),sms_optin:z.boolean().default(false)}).refine(v=>!v.sms_optin||v.phone.length===10,'Enter your phone number to opt in to texts');
export type QuizContact = z.infer<typeof quizContactSchema>;
export function validateQuestions(slug: QuizSlug, input: unknown): QuizQuestion[] {
  const q=questionsSchema.parse(input);
  if(new Set(q.map(v=>v.id)).size!==q.length || q.some(v=>new Set(v.options.map(o=>o.value)).size!==v.options.length))throw new Error('Question and option IDs must be unique');
  if(slug==='emotional-affair-quiz') {
    if(q.length!==24 || q.some(v=>v.role!=='score' || v.options.length!==2 || !v.options.some(o=>o.meaning==='true') || !v.options.some(o=>o.meaning==='false')))throw new Error('Use 24 True/False statements');
  } else {
    for(const [id,role] of [['q1','self'],['q2','spouse']] as const){const v=q.find(v=>v.id===id);if(!v || v.role!==role || v.options.length!==2 || !v.options.some(o=>o.meaning==='pursue') || !v.options.some(o=>o.meaning==='withdraw'))throw new Error('Q1 and Q2 need pursue/withdraw options');}
    if(q.filter(v=>v.role==='self').length!==1 || q.filter(v=>v.role==='spouse').length!==1 || !q.some(v=>v.role==='safety' && v.options.some(o=>o.meaning==='safety') && v.options.some(o=>o.meaning==='none')))throw new Error('Include a safety question with a safety answer');
  }
  return q;
}
export function scoreQuiz(slug: QuizSlug, input: unknown, answers: Record<string,string>) {
  const questions=validateQuestions(slug,input);
  if(Object.keys(answers).length!==questions.length)throw new Error('Answer every question');
  const selected=questions.map(q=>{const o=q.options.find(o=>o.value===answers[q.id]);if(!o)throw new Error('Answer every question');return {q,o};});
  const score=slug==='emotional-affair-quiz'?selected.filter(v=>v.o.meaning==='true').length:null;
  const result=score!==null?emotionalBand(score):`${selected.find(v=>v.q.role==='self')?.o.meaning}-${selected.find(v=>v.q.role==='spouse')?.o.meaning}`;
  return {score,result,safety_concern:selected.some(v=>v.q.role==='safety' && v.o.meaning==='safety'),answers:Object.fromEntries(selected.map(v=>[v.q.id,v.o.label])),answers_summary:selected.map(v=>`${v.q.text}\n${v.o.label}`).join('\n\n')};
}
