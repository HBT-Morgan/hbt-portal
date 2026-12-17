import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { QUIZZES, type QuizSlug } from '@/lib/free-tools/catalog';
import { validateQuestions, SMS_CONSENT, QUIZ_SAFETY_NOTICE } from '@/lib/free-tools/quiz';
import { submitPortalQuiz } from '@/lib/free-tools/free-tools.functions';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
export function PortalQuiz({slug}:{slug:QuizSlug}) {
 const {org}=useOrg();const navigate=useNavigate();const qc=useQueryClient();const submit=useServerFn(submitPortalQuiz);
 const [answers,setAnswers]=useState<Record<string,string>>({});const [busy,setBusy]=useState(false);
 const [safetyOpen,setSafetyOpen]=useState(false);const [safetyAcknowledged,setSafetyAcknowledged]=useState(false);
 const [phone,setPhone]=useState('');const [smsOptin,setSmsOptin]=useState(false);
 const {data,isPending,isError}=useQuery({queryKey:['portal-quiz',org.id,slug],queryFn:async()=>{
  const r=await supabase.from('quiz_definitions').select('*').eq('org_id',org.id).eq('slug',slug).single();if(r.error)throw r.error;
  return {...r.data,questions:validateQuestions(slug,r.data.questions)};
 }});
 return <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6"><Link to="/resources" className="text-sm text-primary">← Free Resources</Link><h1 className="mt-5 text-3xl sm:text-4xl">{QUIZZES.find(q=>q.slug===slug)?.title}</h1>
 {isPending?<p className="mt-6">Loading quiz…</p>:isError?<p role="alert" className="mt-6">The quiz could not be loaded.</p>:data&&<>
 {data.is_placeholder&&<p role="note" className="mt-6 rounded-lg border border-dashed bg-card p-4 text-muted-foreground">PLACEHOLDER quiz, the approved website questions have not been added yet. These are not HBT’s real questions.</p>}
 <form className="mt-8 space-y-8" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await submit({data:{slug,answers,...(slug==='communication-quiz'?{contact:{phone,sms_optin:smsOptin}}:{})}});await qc.invalidateQueries({queryKey:['quiz-result']});await qc.invalidateQueries({queryKey:['free-resources']});await navigate({to:'/results/$quizSlug',params:{quizSlug:slug}});}catch(e){toast.error(e instanceof Error?e.message:'Could not save result');}finally{setBusy(false);}}}>
 {data.questions.map((q,i)=>{const safetyIndex=data.questions.findIndex(v=>v.role==='safety');const safetyQuestion=data.questions[safetyIndex];const mustAcknowledge=safetyQuestion?.options.some(o=>o.value===answers[safetyQuestion.id]&&o.meaning==='safety')&&!safetyAcknowledged;
 if(safetyQuestion&&i>safetyIndex&&(!answers[safetyQuestion.id]||mustAcknowledge))return null;
 return <fieldset key={q.id} className="border-b pb-6"><legend className="mb-4 text-base font-medium leading-6">{i+1}. {q.text}</legend><RadioGroup aria-label={q.text} value={answers[q.id]??''} onValueChange={value=>{setAnswers(a=>({...a,[q.id]:value}));if(q.role==='safety'){setSafetyAcknowledged(false);if(q.options.some(o=>o.value===value&&o.meaning==='safety'))setSafetyOpen(true);}}} className="gap-3">{q.options.map(o=><div key={o.value} className="flex items-center gap-3"><RadioGroupItem id={`${q.id}-${o.value}`} value={o.value}/><Label htmlFor={`${q.id}-${o.value}`} className="min-h-8 cursor-pointer py-1 leading-5">{o.label}</Label></div>)}</RadioGroup></fieldset>;})}
 {slug==='communication-quiz'&&Object.keys(answers).length===data.questions.length&&<section className="space-y-4"><div><Label htmlFor="quiz-phone">Phone (optional)</Label><Input id="quiz-phone" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} pattern="[0-9]{10}" value={phone} onChange={e=>setPhone(e.target.value)} /></div><div className="flex items-start gap-3"><Checkbox id="quiz-sms" checked={smsOptin} onCheckedChange={v=>setSmsOptin(v===true)}/><Label htmlFor="quiz-sms" className="leading-6">{SMS_CONSENT}</Label></div></section>}
 <div className="flex flex-wrap items-center gap-4"><Button type="submit" disabled={busy||Object.keys(answers).length!==data.questions.length}>{busy?'Saving…':'See my result'}</Button><p className="text-sm text-muted-foreground">{Object.keys(answers).length} of {data.questions.length} answered</p></div>
 </form></>}
 <Dialog open={safetyOpen}><DialogContent onEscapeKeyDown={e=>e.preventDefault()} onPointerDownOutside={e=>e.preventDefault()} className="[&>button]:hidden"><DialogTitle>Your safety comes first.</DialogTitle><DialogDescription className="text-base leading-7 text-foreground">{QUIZ_SAFETY_NOTICE}</DialogDescription><div><Button onClick={()=>{setSafetyAcknowledged(true);setSafetyOpen(false);}}>Continue the Quiz →</Button></div></DialogContent></Dialog>
 </main>;
}
