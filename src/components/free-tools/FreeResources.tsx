import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { useEffect, useState } from 'react';
import { BookOpen, FileText, Download, Copy, Printer, ArrowUpRight, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { RESOURCES, QUIZZES, blocks, draftKey, type ContentBlock, type ResourceSlug, type QuizSlug } from '@/lib/free-tools/catalog';
import { DISCOVERY_CALL_URL } from '@/lib/hbt';
import { PortalQuiz } from '@/components/free-tools/PortalQuiz';
import { freeResourceUrl } from '@/lib/free-tools/free-tools.functions';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

export function useFreeResources() {
  const { userId } = useOrg();
  return useQuery({queryKey:['free-resources',userId],queryFn:async()=>{
    const [a,q] = await Promise.all([supabase.from('resource_access').select('resource_slug,granted_at').eq('user_id',userId),supabase.from('quiz_submissions').select('quiz_slug,result_key,created_at').eq('user_id',userId).order('created_at',{ascending:false})]);
    if(a.error || q.error) throw new Error('Your resources could not be loaded');
    return {access:a.data, quizzes:q.data};
  }});
}
export function PdfButton({ slug, variant = 'default' }: { slug: ResourceSlug; variant?: 'default' | 'link' }) {
  const sign = useServerFn(freeResourceUrl);
  const [busy, setBusy] = useState(false);
  return <Button variant={variant} size={variant==='link'?'sm':'lg'} disabled={busy} className={variant==='link'?'px-0':''} onClick={async()=>{const tab=window.open('about:blank','_blank');if(tab)tab.opener=null;setBusy(true);try{const url=await sign({data:{slug,kind:'pdf'}});if(tab)tab.location.href=url;else window.location.href=url;}catch{tab?.close();toast.error('PDF is not available right now');}finally{setBusy(false);}}}><Download className="h-4 w-4"/>Download the PDF</Button>;
}
export function WelcomeBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => { const u = new URL(window.location.href); if (u.searchParams.get('welcome') === '1' && localStorage.getItem('hbt-ft-welcome') !== '1') setShow(true); }, []);
  if (!show) return null;
  const close = () => { localStorage.setItem('hbt-ft-welcome', '1'); setShow(false); const u = new URL(window.location.href); u.searchParams.delete('welcome'); window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash); };
  return <div role="status" className="mb-6 flex items-start justify-between gap-4 rounded-2xl border border-primary/30 bg-accent p-4 print:hidden"><p className="leading-7">Your free account is ready. All five guides and both quizzes are yours. <Link to="/resources" className="font-medium text-primary underline underline-offset-4">See all Free Resources</Link></p><button type="button" aria-label="Dismiss welcome message" onClick={close} className="text-xl leading-none text-muted-foreground hover:text-foreground">×</button></div>;
}
export function FreeResourceCards() {
  const {data,isPending,isError} = useFreeResources();
  if(isPending) return <p className="text-muted-foreground">Loading your resources…</p>;
  if(isError) return <p role="alert">Your resources could not be loaded. Please try again.</p>;
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {RESOURCES.map(r=>{const claim=data?.access.find(a=>a.resource_slug===r.slug);return <div key={r.slug} className="flex min-h-40 flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-primary"><FileText className="h-6 w-6 text-primary"/><h3 className="mt-3 font-display text-xl"><Link to="/resources/$resourceSlug" params={{resourceSlug:r.slug}} className="hover:text-primary">{r.title}</Link></h3><div className="mt-auto flex flex-wrap items-center gap-3 pt-4"><Button asChild variant="outline"><Link to="/resources/$resourceSlug" params={{resourceSlug:r.slug}}>Open resource</Link></Button><PdfButton slug={r.slug} variant="link"/></div>{claim&&claim.granted_at&&<p className="mt-2 text-xs text-muted-foreground">Yours since {new Date(claim.granted_at).toLocaleDateString()}</p>}</div>;})}
    {QUIZZES.map(q=>{const saved=data?.quizzes.some(s=>s.quiz_slug===q.slug);const quizPath=q.slug==='emotional-affair-quiz'?'/quizzes/emotional-affair-quiz':'/quizzes/communication-quiz';return <div key={q.slug} className="flex min-h-40 flex-col rounded-2xl border bg-card p-5"><ClipboardList className="h-6 w-6 text-primary"/><h3 className="mt-3 font-display text-xl">{q.title}</h3><div className="mt-auto flex flex-wrap gap-3 pt-4">{saved?<><Button asChild variant="outline"><Link to="/results/$quizSlug" params={{quizSlug:q.slug}}>See your result</Link></Button><Link to={quizPath} className="self-center text-sm text-primary">Retake</Link></>:<Button asChild variant="outline"><Link to={quizPath}>Take the quiz</Link></Button>}</div></div>;})}
  </div>;
}
export function MyFreeResources() { return <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><p className="text-sm text-gold-dark">Free Tools</p><h1 className="mt-2 text-4xl">Free Resources</h1><div className="mt-8"><FreeResourceCards/></div></main>; }
export function NextSteps() { return <section className="mt-10 border-t pt-6 print:hidden"><h2 className="text-2xl">What to do next</h2><div className="mt-4 flex flex-wrap gap-3">{[['Free Assessment','assessment'],['Healing Guide','healing-guide'],['Programs','programs']].map(([title,path])=><Button variant="outline" asChild key={path}><a href={`https://healingbrokentrust.com/${path}`}>{title}<ArrowUpRight className="h-4 w-4"/></a></Button>)}</div></section>; }
export function useDiscoveryUrl() {
  const { org } = useOrg();
  const { data } = useQuery({ queryKey: ['support-discovery', org.id], queryFn: async () => (await supabase.from('support_contact').select('discovery_url').eq('org_id', org.id).maybeSingle()).data?.discovery_url?.trim() || null });
  return data || DISCOVERY_CALL_URL;
}
function CtaBlock({ b }: { b: ContentBlock }) {
  const url = useDiscoveryUrl();
  return <section className="rounded-2xl border bg-card p-6 print:hidden">{b.title && <h2 className="text-2xl">{b.title}</h2>}{b.text && <p className="mt-2 leading-7 text-muted-foreground">{b.text}</p>}<div className="mt-4 flex flex-wrap items-center gap-4"><Button asChild><a href={url} target="_blank" rel="noopener noreferrer">Book a free discovery call<ArrowUpRight className="h-4 w-4"/></a></Button><Link to="/home" hash="programs" className="text-sm font-medium text-primary underline-offset-4 hover:underline">See programs</Link></div></section>;
}
const paras = (t: string, cls = 'mt-3 leading-7') => t.split(/\n\n+/).map((p, n) => <p key={n} className={cls}>{p}</p>);
export function BodyBlock({ b, i, draft, onDraft }: { b: ContentBlock; i: number; draft?: Record<string, string>; onDraft?: (key: string, value: string) => void }) {
  if (b.kind === 'cta') return <CtaBlock b={b}/>;
  const key = draftKey(b, i); const List = b.list === 'ol' ? 'ol' : 'ul';
  return <section>
    {b.title && <h2 className="text-2xl">{b.title}</h2>}
    {b.subtitle && <h3 className="mt-2 text-xl">{b.subtitle}</h3>}
    {b.text && paras(b.text)}
    {b.model && <div className="mt-4 space-y-3">{b.model.split('\n').filter(Boolean).map((q, n) => <blockquote key={n} className="border-l-4 border-primary bg-card px-5 py-4 font-display text-lg italic leading-8">{q}</blockquote>)}</div>}
    {b.list_title && <p className="mt-4 font-semibold">{b.list_title}</p>}
    {b.items && <List className={`mt-3 space-y-3 pl-6 leading-7 ${List === 'ol' ? 'list-decimal' : 'list-disc'} marker:text-primary`}>{b.items.map((it, n) => <li key={n} className="pl-1">{typeof it === 'string' ? (b.quoted ? <span className="font-display text-lg italic">{it}</span> : it) : <><span className="font-semibold">{it.title}</span>{it.text && <span className="mt-1 block text-muted-foreground">{it.text}</span>}</>}</li>)}</List>}
    {b.text_after && paras(b.text_after, 'mt-4 leading-7')}
    {b.note && <p className="mt-3 text-sm italic text-muted-foreground">{b.note}</p>}
    {b.prompt && onDraft && <div className="mt-4"><Label htmlFor={`writing-${key}`} className="leading-6">{b.prompt}</Label><Textarea id={`writing-${key}`} maxLength={10000} className="mt-2 min-h-36" value={draft?.[key] ?? ''} onChange={e => onDraft(key, e.target.value)}/></div>}
  </section>;
}
async function downloadWriting(title:string,text:string) {
  const {jsPDF}=await import('jspdf'); const pdf=new jsPDF();
  pdf.setFontSize(16); pdf.text(title,15,20); pdf.setFontSize(11);
  const lines=pdf.splitTextToSize(text || 'No writing yet.',180) as string[]; let y=32;
  for(const line of lines){if(y>278){pdf.addPage();y=20;}pdf.text(line,15,y);y+=6;}
  pdf.save(`${title.replace(/[^a-z0-9]/gi,'-')}.pdf`);
}
export function ResourcePage({slug}:{slug:ResourceSlug}) {
  const {org,userId}=useOrg();const qc=useQueryClient();const sign=useServerFn(freeResourceUrl);
  const catalog=RESOURCES.find(r=>r.slug===slug);
  const [draft,setDraft]=useState<Record<string,string>>({}); const [loaded,setLoaded]=useState(false); const [dirty,setDirty]=useState(false); const [status,setStatus]=useState(''); const [audio,setAudio]=useState<string>();
  const {data,isPending,isError}=useQuery({queryKey:['free-resource',slug,userId],queryFn:async()=>{
    const [access,asset,saved]=await Promise.all([supabase.from('resource_access').select('granted_at').eq('user_id',userId).eq('resource_slug',slug).maybeSingle(),supabase.from('resource_assets').select('*').eq('slug',slug).eq('org_id',org.id).maybeSingle(),supabase.from('resource_drafts').select('content').eq('user_id',userId).eq('resource_slug',slug).maybeSingle()]);
    if(access.error || asset.error || saved.error) throw new Error('Resource could not be loaded');
    return {claim:access.data,asset:asset.data,saved:saved.data?.content};
  }});
  useEffect(()=>{setLoaded(false);setAudio(undefined);if(data){setDraft(data.saved && typeof data.saved==='object' && !Array.isArray(data.saved)?Object.fromEntries(Object.entries(data.saved).filter((v):v is [string,string]=>typeof v[1]==='string')):{});setLoaded(true);}},[data,slug]);
  useEffect(()=>{if(!loaded || !dirty)return;setStatus('Saving…');const timer=setTimeout(async()=>{const r=await supabase.from('resource_drafts').upsert({org_id:org.id,user_id:userId,resource_slug:slug,content:draft,updated_at:new Date().toISOString()},{onConflict:'user_id,resource_slug'});setStatus(r.error?'Not saved, please try again':'Saved privately');},600);return()=>clearTimeout(timer);},[draft,loaded,dirty,slug,userId,org.id,data?.asset]);
  useEffect(()=>{if(data?.asset?.audio_path)void sign({data:{slug,kind:'audio'}}).then(setAudio).catch(()=>setStatus('Audio is not available'));},[data?.asset?.audio_path,slug,sign]);
  if(!catalog)return null;
  const body=blocks(data?.asset?.body);const title=data?.asset?.title || catalog.title;
  const letterIndex=body.findIndex(b=>b.kind==='letter');
  const letterText=letterIndex<0?'':(draft['letter']??body[letterIndex]?.text??'');
  const editable=letterIndex>=0||body.some(b=>b.prompt);
  const writing=letterIndex>=0?letterText:body.map((b,i)=>b.prompt&&draft[draftKey(b,i)]?`${b.title||b.prompt}\n${draft[draftKey(b,i)]}`:'').filter(Boolean).join('\n\n');
  const update=(key:string,value:string)=>{setDirty(true);setDraft(d=>({...d,[key]:value}));};
  const subject=body.find(b=>b.kind==='subject')?.text;
  return <main className="free-resource-page mx-auto max-w-3xl px-4 py-10 sm:px-6"><WelcomeBanner/><Link to="/resources" className="text-sm text-primary print:hidden">← Free Resources</Link><h1 className="mt-5 text-3xl sm:text-4xl">{title}</h1>{data?.asset?.pdf_path && <div className="mt-5 print:hidden"><PdfButton slug={slug}/></div>}
    {isPending?<p className="mt-6">Loading…</p>:isError?<p className="mt-6" role="alert">This resource could not be loaded.</p>:data?<>
    
    {data.asset?.intro && <p className="mt-4 text-lg leading-8 text-muted-foreground">{data.asset.intro}</p>}
    <div className="mt-6 flex flex-wrap items-center gap-2 pr-20 print:hidden md:pr-0"><Button variant="outline" onClick={()=>window.print()}><Printer className="h-4 w-4"/>Print</Button></div>
    {slug==='21-things' && (audio?<audio className="mt-6 w-full" controls src={audio}/>:data.asset?.audio_path?null:<p className="mt-4 text-sm text-muted-foreground">Audio coming soon</p>)}
    {!body.length && <p className="mt-8 rounded-lg border border-dashed bg-card p-5 text-muted-foreground">Content coming soon</p>}
    <div className="mt-8 space-y-8">{body.map((b,i)=>{
      if(b.kind==='disclaimer')return <aside key={i} role="note" className="rounded-2xl border border-destructive/40 bg-card p-5 text-sm leading-6">{b.title&&<p className="font-semibold">{b.title}</p>}<p className={b.title?'mt-2':''}>{b.text}</p></aside>;
      if(b.kind==='subject')return <section key={i}><p className="text-xs font-semibold uppercase tracking-wide text-gold-dark">Suggested subject line</p><p className="mt-2 font-display text-xl">{b.text}</p></section>;
      if(b.kind==='letter')return <section key={i}><Label htmlFor="letter" className="text-base">{b.title||'Your letter'}</Label><Textarea id="letter" maxLength={20000} className="mt-3 min-h-80 leading-7" value={letterText} onChange={e=>update('letter',e.target.value)}/><Button variant="outline" className="mt-3 print:hidden" onClick={()=>navigator.clipboard.writeText(letterText).then(()=>toast.success('Letter copied')).catch(()=>toast.error('Could not copy'))}><Copy className="h-4 w-4"/>Copy letter</Button></section>;
      return <BodyBlock key={i} b={b} i={i} draft={draft} onDraft={update}/>;})}</div>
    {editable && <><p role="status" className="mt-4 text-xs text-muted-foreground print:hidden">{status}</p><div className="mt-6 flex flex-wrap gap-2 pr-20 print:hidden md:pr-0"><Button variant="outline" onClick={()=>navigator.clipboard.writeText(subject&&letterIndex>=0?`Subject: ${subject}\n\n${writing}`:writing).then(()=>toast.success('Copied')).catch(()=>toast.error('Could not copy'))}><Copy className="h-4 w-4"/>{slug==='apology-template'?'Copy my apology':letterIndex>=0?'Copy with subject line':'Copy my notes'}</Button><Button onClick={()=>downloadWriting(title,writing)}><Download className="h-4 w-4"/>Download as PDF</Button></div></>}
    </>:null}
  </main>;
}
export function QuizResultPage({slug}:{slug:QuizSlug}) {
  const {userId,org}=useOrg();const quiz=QUIZZES.find(q=>q.slug===slug);
  const {data,isPending,isError}=useQuery({queryKey:['quiz-result',slug,userId],queryFn:async()=>{
    const r=await supabase.from('quiz_submissions').select('*').eq('user_id',userId).eq('quiz_slug',slug).order('created_at',{ascending:false});if(r.error)throw r.error;
    const latest=r.data?.[0];
    const c=latest?await supabase.from('quiz_result_content').select('*').eq('org_id',org.id).eq('quiz_slug',slug).eq('result_key',latest.result_key).maybeSingle():null;
    return {submission:latest,history:r.data??[],copy:c?.data};
  }});
  if(!quiz)return null;
  const s=data?.submission;
  if(data && !s) return <PortalQuiz slug={slug}/>;
  return <main className="free-resource-page mx-auto max-w-3xl px-4 py-10 sm:px-6"><WelcomeBanner/>
    {s?.safety_concern && <div role="alert" className="mb-8 rounded-lg border border-destructive bg-card p-5 font-medium text-destructive">If you are in danger right now, call 911. The National Domestic Violence Hotline is free, confidential, and available 24/7: call 1-800-799-7233 or text START to 88788.</div>}
    <Link to="/resources" className="text-sm text-primary">← Free Resources</Link><h1 className="mt-5 text-3xl sm:text-4xl">{quiz.title}</h1>
    {isPending?<p className="mt-6">Loading your result…</p>:isError?<p role="alert">Your result could not be loaded.</p>:!s?null:<>
    {slug==='emotional-affair-quiz'&&<p className="mt-6 text-sm text-muted-foreground">You answered True to {s.score} of 24 statements.</p>}<h2 className="mt-3 text-2xl">{data.copy?.title || s.result_key.split('-').join(' · ')}</h2>
    {!blocks(data.copy?.body).length?<p className="mt-6 rounded-lg border border-dashed bg-card p-5 text-muted-foreground">Your result explanation is on its way.</p>:<div className="mt-4 space-y-8">{blocks(data.copy?.body).map((b,i)=><BodyBlock key={i} b={b} i={i}/>)}</div>}
    <details className="mt-8 border-y py-4"><summary className="cursor-pointer font-semibold">Your answers</summary><p className="mt-4 whitespace-pre-wrap text-sm leading-7">{s.answers_summary || Object.entries(s.answers as Record<string,string>).map(([q,a])=>`${q}: ${a}`).join('\n')}</p></details></>}
    {(data?.history.length??0)>1&&<details className="mt-8 border-y py-4"><summary className="cursor-pointer font-semibold">Past results ({data?.history.length})</summary><ul className="mt-4 space-y-4">{data?.history.map(h=><li key={h.id}><p className="text-sm font-medium">{new Date(h.created_at).toLocaleString()} · {h.result_key.split('-').join(' · ')}{h.score!==null?` · ${h.score} / 24`:''}</p>{h.safety_concern&&<p className="mt-1 text-sm text-destructive">Safety concern recorded</p>}<details className="mt-2"><summary className="cursor-pointer text-sm text-muted-foreground">Answers</summary><p className="mt-2 whitespace-pre-wrap text-sm">{h.answers_summary}</p></details></li>)}</ul></details>}
    <div className="mt-8 flex flex-wrap items-center gap-4"><Button asChild><Link to={slug==='emotional-affair-quiz'?'/quizzes/emotional-affair-quiz':'/quizzes/communication-quiz'}>Retake the quiz</Link></Button><a className="text-sm text-primary underline" href={`https://healingbrokentrust.com/free-tools#${slug}`}>Take it on the website</a></div>
  </main>;
}
