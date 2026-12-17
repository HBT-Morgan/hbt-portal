import { buildOptInSnippet } from '@/lib/free-tools/embed-snippet';
import { SMS_CONSENT } from '@/lib/free-tools/quiz';
import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { RESOURCES, QUIZZES, blocks, PORTAL_ORIGIN } from '@/lib/free-tools/catalog';
import { freeToolsSettings, saveFreeToolsSettings, saveQuizDefinition, sendFreeToolsTest } from '@/lib/free-tools/free-tools.functions';
import { validateQuestions, type QuizQuestion } from '@/lib/free-tools/quiz';
import type { QuizSlug } from '@/lib/free-tools/catalog';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
const INTAKE_URL = `${PORTAL_ORIGIN}/api/public/free-tools/intake`;
const EXAMPLE_TEMPLATE = { form_type: 'template', lead_magnet: 'apology-template', lead_magnet_name: 'Template to Apologize Effectively', first_name: 'Jane', last_name: 'Doe', full_name: 'Jane Doe', email: 'jane@example.com', phone: '+15555550123', sms_optin: false, source: 'free-tools', page_url: 'https://healingbrokentrust.com/free-tools', submitted_at: '2026-11-12T20:00:00Z', utm_source: 'website' };
const EXAMPLE_QUIZ = { form_type: 'quiz', quiz: 'emotional-affair-quiz', quiz_name: 'Is It an Emotional Affair?', quiz_result: 'some-signs', quiz_score: 9, safety_concern: false, q1: 'True', answers_summary: '1. True', first_name: 'Jane', last_name: 'Doe', full_name: 'Jane Doe', email: 'jane@example.com', source: 'free-tools', page_url: 'https://healingbrokentrust.com/free-tools', submitted_at: '2026-11-12T20:00:00Z' };
const GHL_TEMPLATE = `{
  "form_type": "template",
  "lead_magnet": "apology-template",
  "first_name": "{{contact.first_name}}",
  "last_name": "{{contact.last_name}}",
  "full_name": "{{contact.name}}",
  "email": "{{contact.email}}",
  "phone": "{{contact.phone}}",
  "sms_optin": false,
  "source": "free-tools",
  "page_url": "https://healingbrokentrust.com/free-tools",
  "submitted_at": "{{right_now.iso}}"
}`;
const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied')).catch(() => toast.error('Could not copy'));
export function FreeToolsIntegrationSettings() {
  const get=useServerFn(freeToolsSettings),save=useServerFn(saveFreeToolsSettings),test=useServerFn(sendFreeToolsTest);
  const {data}=useQuery({queryKey:['free-tools-settings'],queryFn:()=>get()});
  const [url,setUrl]=useState(''),[origins,setOrigins]=useState('');const [sample,setSample]=useState<'template'|'quiz'>('template');const [result,setResult]=useState<string>();const [busy,setBusy]=useState(false);
  useEffect(()=>{if(data){setUrl(data.webhook_url);setOrigins(data.allowed_origins.join('\n'));}},[data]);
  const snippet=buildOptInSnippet(INTAKE_URL, SMS_CONSENT);
  const example=JSON.stringify(sample==='template'?EXAMPLE_TEMPLATE:EXAMPLE_QUIZ,null,2);
  return <section className="mt-6 space-y-5 border-t pt-6"><h2 className="text-2xl">Free Tools</h2>
    <div><Label>Website form endpoint</Label><div className="mt-1 flex flex-wrap items-center gap-2"><code className="break-all rounded-md border bg-card px-3 py-2 text-sm">POST {INTAKE_URL}</code><Button variant="outline" size="sm" onClick={()=>copy(INTAKE_URL)}>Copy URL</Button></div><p className="mt-1 text-xs text-muted-foreground">Send JSON (Content-Type: application/json) from an allowed origin below.</p></div>
    <div className="grid gap-4 text-sm sm:grid-cols-2"><div><p className="font-semibold">Required fields</p><p className="mt-1 leading-6 text-muted-foreground">form_type ("template" or "quiz"), first_name, last_name, full_name, email, source ("free-tools"), page_url (https), submitted_at (ISO date). Templates add lead_magnet. Quizzes add quiz and quiz_result (emotional-affair-quiz also needs quiz_score 0 to 24; communication-quiz needs q1 and q2).</p></div><div><p className="font-semibold">Optional fields</p><p className="mt-1 leading-6 text-muted-foreground">phone (+E.164), sms_optin, lead_magnet_name, quiz_name, safety_concern, answers_summary, q1 to q100, utm_source, utm_medium, utm_campaign, utm_term, utm_content, gclid, fbclid, is_test.</p></div>
    <div><p className="font-semibold">Template slugs (lead_magnet)</p><ul className="mt-1 space-y-0.5 font-mono text-xs">{RESOURCES.map(r=><li key={r.slug}>{r.slug}</li>)}</ul></div><div><p className="font-semibold">Quiz slugs and results</p><ul className="mt-1 space-y-0.5 font-mono text-xs">{QUIZZES.map(q=><li key={q.slug}>{q.slug}: {q.outcomes.join(', ')}</li>)}</ul></div></div>
    <div><div className="flex flex-wrap items-center gap-3"><Label>Example payload</Label><Select value={sample} onValueChange={v=>setSample(v==='quiz'?'quiz':'template')}><SelectTrigger className="h-8 w-40" aria-label="Example type"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="template">Template</SelectItem><SelectItem value="quiz">Quiz</SelectItem></SelectContent></Select></div><pre className="mt-2 max-h-72 overflow-auto rounded-md border bg-card p-3 text-xs">{example}</pre>
    <div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>copy(example)}>Copy example</Button><Button variant="outline" size="sm" onClick={()=>copy(GHL_TEMPLATE)}>Copy GHL webhook payload template</Button><Button size="sm" disabled={busy} onClick={async()=>{setBusy(true);try{const r=await test({data:{payload:JSON.parse(example)}});setResult(`${r.status}\n${(()=>{try{return JSON.stringify(JSON.parse(r.body),null,2);}catch{return r.body;}})()}`);}catch(e){setResult(e instanceof Error?e.message:'Test failed');}finally{setBusy(false);}}}>Send test</Button></div>
    <p className="mt-1 text-xs text-muted-foreground">Tests are marked is_test: they are checked like a real submission but create no account, claim, email or GoHighLevel update.</p>
    {result&&<pre role="status" className="mt-2 overflow-auto rounded-md border bg-card p-3 text-xs">{result}</pre>}</div>
    <div className="rounded-xl border bg-card p-4"><Label>Website quiz widgets</Label><p className="mt-1 text-sm text-muted-foreground">Paste on a page of an allowed origin; visitors take the quiz on the website and see their result only inside the portal.</p>{QUIZZES.map(q=>{const code=`<div data-hbt-quiz="${q.slug}"></div>\n<script src="${PORTAL_ORIGIN}/widget/quiz.js" async></script>`;return <div key={q.slug} className="mt-3"><p className="text-sm font-medium">{q.title}</p><pre className="mt-1 overflow-auto rounded-md border bg-background p-3 text-xs">{code}</pre><Button className="mt-1" variant="outline" size="sm" onClick={()=>copy(code)}>Copy {q.title} widget</Button></div>;})}</div>
    <div className="rounded-xl border bg-card p-4"><Label>Website opt-in form (embed snippet)</Label><p className="mt-1 text-sm text-muted-foreground">Paste into a website page on an allowed origin. Change <code>data-slug</code> to the guide for that page. Every opt-in unlocks all five guides and both quizzes; the slug is kept for tagging. New people are signed straight in; existing members are sent to sign-in and emailed a secure link.</p><p className="mt-2 text-xs text-muted-foreground">This endpoint is called by the visitor's browser and only accepts the allowed origins below. It is not a GoHighLevel workflow webhook. GoHighLevel still receives the contact and tags through the portal's background sync.</p><pre className="mt-3 max-h-56 overflow-auto rounded-md border bg-background p-3 text-xs">{snippet}</pre><Button className="mt-2" variant="outline" size="sm" onClick={()=>copy(snippet)}>Copy snippet</Button></div>
    <div><p className="text-sm font-semibold">Current allowed origins</p><ul className="mt-1 space-y-0.5 font-mono text-xs">{(data?.allowed_origins??[]).map(o=><li key={o}>{o}</li>)}</ul></div>
    <div><Label htmlFor="ft-webhook">Free Tools webhook URL</Label><Input id="ft-webhook" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></div><div><Label htmlFor="ft-origins">Allowed origins (one per line)</Label><Textarea id="ft-origins" value={origins} onChange={e=>setOrigins(e.target.value)}/></div><Button onClick={async()=>{try{await save({data:{webhook_url:url,allowed_origins:origins.split('\n').map(s=>s.trim()).filter(Boolean)}});toast.success('Saved');}catch(e){toast.error(e instanceof Error?e.message:'Could not save');}}}>Save Free Tools settings</Button></section>;
}
export function FreeToolsContentAdmin() {
  const {org}=useOrg();const {data:counts}=useQuery({queryKey:['free-tools-counts',org.id],queryFn:async()=> (await supabase.rpc('free_tools_counts',{_org:org.id})).data as {resources:number;quizzes:number}|null});
  return <section className="mt-8 border-t pt-6"><p className="mb-4 text-sm text-muted-foreground">{counts?.resources??0} resources claimed · {counts?.quizzes??0} quiz submissions</p><Tabs defaultValue="resources"><TabsList><TabsTrigger value="resources">Free Resources</TabsTrigger><TabsTrigger value="quizzes">Quizzes</TabsTrigger><TabsTrigger value="results">Quiz results</TabsTrigger></TabsList><TabsContent value="resources"><ResourceEditor/></TabsContent><TabsContent value="quizzes"><QuizQuestionEditor/></TabsContent><TabsContent value="results"><QuizCopyEditor/></TabsContent></Tabs></section>;
}
function ResourceEditor() {
  const {org}=useOrg();const qc=useQueryClient();const [slug,setSlug]=useState<string>(RESOURCES[0].slug);
  const {data}=useQuery({queryKey:['resource-assets-admin',org.id,slug],queryFn:async()=> (await supabase.from('resource_assets').select('*').eq('org_id',org.id).eq('slug',slug).maybeSingle()).data});
  const [f,setF]=useState({title:'',intro:'',pdf_path:'',audio_path:'',body:''});
  useEffect(()=>{setF({title:data?.title || RESOURCES.find(r=>r.slug===slug)?.title || '',intro:data?.intro||'',pdf_path:data?.pdf_path||'',audio_path:data?.audio_path||'',body:JSON.stringify(data?.body||[],null,2)});},[data,slug]);
  async function upload(file:File,kind:'pdf'|'audio') {
    if(kind==='pdf' && file.type!=='application/pdf' || kind==='audio' && !file.type.startsWith('audio/')){toast.error('Choose a PDF or audio file');return;}
    const path=`${org.id}/${slug}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]/g,'_')}`;
    const r=await supabase.storage.from('free-resources').upload(path,file);if(r.error){toast.error('Upload failed');return;}
    setF(x=>({...x,[`${kind}_path`]:path}));
  }
  return <div className="mt-4 space-y-4"><Select value={slug} onValueChange={setSlug}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{RESOURCES.map(r=><SelectItem value={r.slug} key={r.slug}>{r.title}</SelectItem>)}</SelectContent></Select><div><Label>Title</Label><Input value={f.title} maxLength={200} onChange={e=>setF({...f,title:e.target.value})}/></div><div><Label>Intro</Label><Textarea value={f.intro} onChange={e=>setF({...f,intro:e.target.value})}/></div><div className="grid gap-4 sm:grid-cols-2"><div><Label>Upload PDF</Label><Input type="file" accept="application/pdf" onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file,'pdf');}}/>{f.pdf_path&&<p className="mt-1 text-xs text-muted-foreground">PDF attached</p>}</div><div><Label>Upload audio</Label><Input type="file" accept="audio/*" onChange={e=>{const file=e.target.files?.[0];if(file)void upload(file,'audio');}}/>{f.audio_path&&<p className="mt-1 text-xs text-muted-foreground">Audio attached</p>}</div></div><BlockEditor value={f.body} onChange={body=>setF({...f,body})}/><Button onClick={async()=>{try{const body=JSON.parse(f.body);if(!Array.isArray(body)||blocks(body).length!==body.length)throw new Error('Invalid content blocks');const r=await supabase.from('resource_assets').upsert({slug,org_id:org.id,title:f.title.trim(),intro:f.intro.trim(),pdf_path:f.pdf_path||null,audio_path:f.audio_path||null,body,updated_at:new Date().toISOString()});if(r.error)throw r.error;toast.success('Saved');qc.invalidateQueries({queryKey:['resource-assets-admin']});}catch{toast.error('Could not save content');}}}>Save resource</Button></div>;
}
function BlockEditor({value,onChange}:{value:string;onChange:(v:string)=>void}) {
  let list: ReturnType<typeof blocks>=[];try{list=blocks(JSON.parse(value));}catch{}
  const update=(i:number,key:string,text:string)=>onChange(JSON.stringify(list.map((b,n)=>n===i?{...b,[key]:text}:b)));
  return <div className="space-y-4">{list.map((b,i)=><div key={i} className="space-y-2 border-b pb-4"><div><Label>Section title</Label><Input value={b.title||''} onChange={e=>update(i,'title',e.target.value)}/></div><div><Label>Approved content</Label><Textarea value={b.text||''} onChange={e=>update(i,'text',e.target.value)}/></div><div><Label>Private writing prompt</Label><Input value={b.prompt||''} onChange={e=>update(i,'prompt',e.target.value)}/></div><Button variant="ghost" onClick={()=>onChange(JSON.stringify(list.filter((_,n)=>n!==i)))}>Remove section</Button></div>)}<Button variant="outline" onClick={()=>onChange(JSON.stringify([...list,{title:'',text:'',prompt:''}]))}>Add section</Button><details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Advanced: edit lists, quotes and notes</summary><Textarea aria-label="Content blocks" className="mt-2 min-h-60 font-mono text-xs" defaultValue={JSON.stringify(list,null,2)} key={value.length} onBlur={e=>{try{const v=JSON.parse(e.target.value);if(Array.isArray(v)&&blocks(v).length===v.length)onChange(JSON.stringify(v));else toast.error('Invalid content blocks');}catch{toast.error('Invalid content blocks');}}}/></details></div>;
}
function QuizCopyEditor() {
  const {org}=useOrg();const [key,setKey]=useState('emotional-affair-quiz:few-signs');const [slug='emotional-affair-quiz',result='few-signs']=key.split(':');
  const {data}=useQuery({queryKey:['quiz-copy-admin',org.id,key],queryFn:async()=> (await supabase.from('quiz_result_content').select('*').eq('org_id',org.id).eq('quiz_slug',slug).eq('result_key',result).maybeSingle()).data});
  const [title,setTitle]=useState(''),[body,setBody]=useState('[]'),[draft,setDraft]=useState(false);useEffect(()=>{setTitle(data?.title||'');setBody(JSON.stringify(data?.body||[]));setDraft(data?.is_draft??false);},[data,key]);
  return <div className="mt-4 space-y-4"><Select value={key} onValueChange={setKey}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{QUIZZES.flatMap(q=>q.outcomes.map(o=><SelectItem key={`${q.slug}:${o}`} value={`${q.slug}:${o}`}>{q.title} · {o}</SelectItem>))}</SelectContent></Select>{draft&&<span className="inline-block rounded-full border border-primary/40 bg-card px-3 py-1 text-xs font-medium text-primary">Draft, review before launch</span>}<div><Label>Outcome title</Label><Input value={title} onChange={e=>setTitle(e.target.value)}/></div><BlockEditor value={body} onChange={setBody}/><div className="flex items-center gap-3"><Checkbox id="result-reviewed" checked={!draft} onCheckedChange={v=>setDraft(v!==true)}/><Label htmlFor="result-reviewed">Reviewed and approved</Label></div><Button onClick={async()=>{const r=await supabase.from('quiz_result_content').upsert({org_id:org.id,quiz_slug:slug,result_key:result,title,body:JSON.parse(body),is_draft:draft,updated_at:new Date().toISOString()});r.error?toast.error('Could not save'):toast.success('Saved');}}>Save result copy</Button></div>;
}

function QuizQuestionEditor() {
 const {org}=useOrg();const qc=useQueryClient();const save=useServerFn(saveQuizDefinition);
 const [slug,setSlug]=useState<QuizSlug>('emotional-affair-quiz');const [questions,setQuestions]=useState<QuizQuestion[]>([]);const [placeholder,setPlaceholder]=useState(true);const [busy,setBusy]=useState(false);
 const {data}=useQuery({queryKey:['quiz-definitions-admin',org.id,slug],queryFn:async()=>{const r=await supabase.from('quiz_definitions').select('*').eq('org_id',org.id).eq('slug',slug).single();if(r.error)throw r.error;return r.data;}});
 useEffect(()=>{if(data){try{setQuestions(validateQuestions(slug,data.questions));setPlaceholder(data.is_placeholder);}catch{toast.error('Question settings are invalid');}}},[data,slug]);
 const update=(i:number,patch:Partial<QuizQuestion>)=>setQuestions(q=>q.map((v,n)=>n===i?{...v,...patch}:v));
 return <div className="mt-4 space-y-6"><Select value={slug} onValueChange={v=>{if(v==='emotional-affair-quiz'||v==='communication-quiz')setSlug(v);}}><SelectTrigger aria-label="Quiz"><SelectValue/></SelectTrigger><SelectContent>{QUIZZES.map(q=><SelectItem value={q.slug} key={q.slug}>{q.title}</SelectItem>)}</SelectContent></Select>
 <div className="flex items-center gap-3"><Checkbox id="quiz-placeholder" checked={placeholder} onCheckedChange={v=>setPlaceholder(v===true)}/><Label htmlFor="quiz-placeholder">Placeholder questions, approved website text pending</Label></div>
 {questions.map((q,i)=><section key={q.id} className="space-y-3 border-b pb-6"><Label htmlFor={`question-${q.id}`}>Question {i+1} ({q.id})</Label><Textarea id={`question-${q.id}`} value={q.text} maxLength={2000} onChange={e=>update(i,{text:e.target.value})}/>
 {slug==='communication-quiz'&&i>1&&<Select value={q.role} onValueChange={v=>{if(v==='safety'||v==='other')update(i,{role:v});}}><SelectTrigger aria-label={`Question ${i+1} purpose`}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="other">Additional question</SelectItem><SelectItem value="safety">Safety question</SelectItem></SelectContent></Select>}
 {q.options.map((o,j)=><div key={j} className="grid gap-2 sm:grid-cols-2"><div><Label htmlFor={`${q.id}-label-${j}`}>Option {j+1}</Label><Input id={`${q.id}-label-${j}`} value={o.label} maxLength={1000} onChange={e=>update(i,{options:q.options.map((v,n)=>n===j?{...v,label:e.target.value}:v)})}/></div><div><Label>Answer meaning</Label><Select value={o.meaning} onValueChange={v=>update(i,{options:q.options.map((o,n)=>n===j?{...o,meaning:v as QuizQuestion['options'][number]['meaning']}:o)})}><SelectTrigger aria-label={`Question ${i+1} option ${j+1} meaning`}><SelectValue/></SelectTrigger><SelectContent>{(slug==='emotional-affair-quiz'?['true','false']:q.role==='self'||q.role==='spouse'?['pursue','withdraw']:['none','safety']).map(m=><SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select></div></div>)}
 {slug==='communication-quiz'&&i>1&&<div className="flex flex-wrap gap-3"><Button variant="outline" disabled={q.options.length>=10} onClick={()=>update(i,{options:[...q.options,{value:crypto.randomUUID(),label:'PLACEHOLDER option',meaning:'none'}]})}>Add option</Button><Button variant="ghost" disabled={q.options.length<=2} onClick={()=>update(i,{options:q.options.slice(0,-1)})}>Remove last option</Button><Button variant="ghost" onClick={()=>setQuestions(v=>v.filter((_,n)=>n!==i))}>Remove question</Button></div>}
 </section>)}
 {slug==='communication-quiz'&&<Button variant="outline" onClick={()=>{const n=Math.max(...questions.map(q=>Number(q.id.slice(1))))+1;setQuestions(q=>[...q,{id:`q${n}`,text:'PLACEHOLDER, approved website question pending',role:'other',options:[{value:'a',label:'PLACEHOLDER option A',meaning:'none'},{value:'b',label:'PLACEHOLDER option B',meaning:'none'}]}]);}}>Add question</Button>}
 <Button disabled={busy||!data} onClick={async()=>{setBusy(true);try{await save({data:{slug,questions,is_placeholder:placeholder}});await qc.invalidateQueries({queryKey:['quiz-definitions-admin']});toast.success('Questions saved');}catch(e){toast.error(e instanceof Error?e.message:'Could not save questions');}finally{setBusy(false);}}}>Save questions</Button></div>;
}
