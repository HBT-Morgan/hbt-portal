import {createClient} from '@supabase/supabase-js';
import {randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {scoreQuiz,validateQuestions,quizContactSchema} from '../src/lib/free-tools/quiz';
import {savePortalQuiz} from '../src/lib/free-tools/quiz.server';
import {RESOURCES} from '../src/lib/free-tools/catalog';
import approved from '../src/lib/free-tools/approved-questions.json';
import {elevate} from './qa-mfa';
const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY,pub=process.env.VITE_SUPABASE_PUBLISHABLE_KEY??process.env.SUPABASE_PUBLISHABLE_KEY;
if(!url||!key||!pub)throw new Error('QA unavailable');
const admin=createClient(url,key,{auth:{persistSession:false}}),client=()=>createClient(url,pub,{auth:{persistSession:false}});
const org=(await admin.from('organizations').select('id').eq('slug','healing-broken-trust').single()).data;if(!org)throw new Error('HBT missing');
const tag=randomBytes(5).toString('hex'),pw=randomBytes(18).toString('hex')+'Aa1!',uids:string[]=[],paths:string[]=[];const checks:[string,boolean][]=[];
const check=(n:string,v:boolean)=>checks.push([n,v]);
const assets=(await admin.from('resource_assets').select('*').eq('org_id',org.id)).data??[];
const defs=(await admin.from('quiz_definitions').select('*').eq('org_id',org.id)).data??[];
async function user(role?:'member'|'client_admin') {const email=`qa-quiz-${tag}-${uids.length}@hbt.example`;const u=(await admin.auth.admin.createUser({email,password:pw,email_confirm:true})).data.user;if(!u)throw new Error('Fixture');uids.push(u.id);await admin.from('profiles').upsert({id:u.id,email});if(role)await admin.from('org_members').insert({org_id:org.id,user_id:u.id,role});const c=client();await c.auth.signInWithPassword({email,password:pw});return {c,id:u.id};}
try {
 check('optional communication contact defaults to no phone and no SMS',quizContactSchema.parse({}).phone===''&&quizContactSchema.parse({}).sms_optin===false);
 check('communication phone must contain exactly ten digits',!quizContactSchema.safeParse({phone:'91855',sms_optin:false}).success);
 check('SMS consent requires a phone number',!quizContactSchema.safeParse({phone:'',sms_optin:true}).success);
 const member=await user('member'),other=await user('member'),outsider=await user(),staff=await user('client_admin'),anon=client();
 check('member automatically holds all five guides',((await admin.from('resource_access').select('id').eq('user_id',member.id)).data??[]).length===5);
 for(const r of RESOURCES){const path=`${org.id}/${r.slug}/qa-${tag}.pdf`;paths.push(path);const up=await admin.storage.from('free-resources').upload(path,new Blob(['%PDF-1.4\nQA fixture PDF\n%%EOF'],{type:'application/pdf'}));if(up.error)throw up.error;
  const asset=await admin.from('resource_assets').upsert({org_id:org.id,slug:r.slug,title:r.title,pdf_path:path,body:[]});if(asset.error)throw asset.error;
  check(`${r.slug} readable without claim`,(await member.c.from('resource_assets').select('slug').eq('slug',r.slug)).data?.length===1);
  const dl=await member.c.storage.from('free-resources').download(path);check(`${r.slug} PDF downloadable without claim`,!dl.error&&!!dl.data);
  check(`${r.slug} signed-out PDF denied`,!!(await anon.storage.from('free-resources').download(path)).error);
  check(`${r.slug} nonmember PDF denied`,!!(await outsider.c.storage.from('free-resources').download(path)).error);
  check(`${r.slug} own draft saves without claim`,!(await member.c.from('resource_drafts').upsert({org_id:org.id,user_id:member.id,resource_slug:r.slug,content:{'0':'QA private'}})).error);
 }
 check('nonmember reads no templates',(await outsider.c.from('resource_assets').select('*')).data?.length===0);
 const ar=await anon.from('resource_assets').select('*');check('signed-out reads no templates',!!ar.error||ar.data?.length===0);
 check('other member cannot read drafts',(await other.c.from('resource_drafts').select('*').eq('user_id',member.id)).data?.length===0);
 const emotional=defs.find(d=>d.slug==='emotional-affair-quiz');const comm=defs.find(d=>d.slug==='communication-quiz');if(!emotional||!comm)throw new Error('Definitions missing');
 const eq=validateQuestions('emotional-affair-quiz',emotional.questions),cq=validateQuestions('communication-quiz',comm.questions);
 check('approved emotional definition loaded exactly',isDeepStrictEqual(eq,approved['emotional-affair-quiz'])&&!emotional.is_placeholder);
 check('approved communication definition loaded exactly',isDeepStrictEqual(cq,approved['communication-quiz'])&&!comm.is_placeholder);
 const answers=(n:number)=>Object.fromEntries(eq.map((q,i)=>[q.id,q.options.find(o=>o.meaning===(i<n?'true':'false'))?.value??'']));
 let contactDenied=false;try{await savePortalQuiz(member.c,admin,member.id,'emotional-affair-quiz',answers(0),{phone:'9185551234',sms_optin:true})}catch{contactDenied=true}check('emotional quiz rejects phone and SMS collection',contactDenied);
 for(const [n,band] of [[0,'few-signs'],[7,'few-signs'],[8,'some-signs'],[15,'some-signs'],[16,'many-signs'],[24,'many-signs']] as const){
  const score=scoreQuiz('emotional-affair-quiz',eq,answers(n));check(`True count ${n} yields ${band}`,score.score===n&&score.result===band);
  const saved=await savePortalQuiz(member.c,admin,member.id,'emotional-affair-quiz',answers(n));const row=(await member.c.from('quiz_submissions').select('*').eq('id',saved.id).single()).data;check(`portal ${n} writes scored private row`,row?.score===n&&row.result_key===band&&row.source==='portal');
  const event=(await admin.from('ghl_outbox').select('event,payload').eq('dedupe_key',`portal-quiz:${saved.id}`).single()).data;check(`portal ${n} writes website-compatible tag`,event?.event==='free_tool_claimed'&&(event.payload as Record<string,unknown>).item_tag===`quiz: emotional-affair-quiz ${band}`);
 }
 for(const self of ['pursue','withdraw'])for(const spouse of ['pursue','withdraw']){
  const a=Object.fromEntries(cq.map(q=>[q.id,(q.options.find(o=>o.meaning===(q.role==='self'?self:q.role==='spouse'?spouse:q.role==='safety'?'safety':'none'))??q.options[0])?.value??'']));
  const saved=await savePortalQuiz(member.c,admin,member.id,'communication-quiz',a,{phone:'9185551234',sms_optin:true});const row=(await member.c.from('quiz_submissions').select('*').eq('id',saved.id).single()).data;
  check(`${self}-${spouse} computes correctly with safety`,row?.result_key===`${self}-${spouse}`&&row.safety_concern===true&&row.source==='portal');
  const event=(await admin.from('ghl_outbox').select('payload').eq('dedupe_key',`portal-quiz:${saved.id}`).single()).data;check(`${self}-${spouse} tag matches website`,(event?.payload as Record<string,unknown>)?.item_tag===`quiz: communication-quiz ${self}-${spouse}`);
 }
 const consents=(await admin.from('free_tools_consents').select('*').eq('user_id',member.id)).data??[];
 check('communication phone normalized with timestamped SMS consent',consents.length===4&&consents.every(c=>c.phone==='+19185551234'&&c.sms_optin&&!!c.sms_optin_at&&c.page_url==='https://portal.healingbrokentrust.com/quizzes/communication-quiz'));
 const profile=(await member.c.from('profiles').select('phone,sms_optin').eq('id',member.id).single()).data;
 check('authenticated communication consent updates own profile',profile?.phone==='+19185551234'&&profile.sms_optin===true);
 const safe=Object.fromEntries(cq.map(q=>[q.id,(q.options.find(o=>o.meaning===(q.role==='self'||q.role==='spouse'?'pursue':'none'))??q.options[0])?.value??'']));check('non-safety answer clears concern',scoreQuiz('communication-quiz',cq,safe).safety_concern===false);
 let incomplete=false;try{scoreQuiz('emotional-affair-quiz',eq,{})}catch{incomplete=true}check('incomplete quiz rejected',incomplete);
 let denied=false;try{await savePortalQuiz(outsider.c,admin,outsider.id,'emotional-affair-quiz',answers(0))}catch{denied=true}check('nonmember cannot submit',denied);
 check('member cannot edit definitions',!!(await member.c.from('quiz_definitions').upsert({...emotional,questions:[]})).error);
 const before=(await staff.c.from('quiz_definitions').update({is_placeholder:false}).eq('slug',emotional.slug).select()).data;check('aal1 admin cannot edit',before?.length===0);
 await elevate(staff.c);const changed=eq.map((q,i)=>i===0?{...q,text:'PLACEHOLDER QA edited question'}:q);
 const edit=await staff.c.from('quiz_definitions').update({questions:changed}).eq('slug',emotional.slug).select();check('aal2 admin edits questions',!edit.error&&edit.data?.length===1);check('member reads updated question',(await member.c.from('quiz_definitions').select('questions').eq('slug',emotional.slug).single()).data?.questions?.[0]?.text==='PLACEHOLDER QA edited question');
 check('other member cannot read quiz history',(await other.c.from('quiz_submissions').select('*').eq('user_id',member.id)).data?.length===0);
 check('admin cannot read private quiz history',(await staff.c.from('quiz_submissions').select('*').eq('user_id',member.id)).data?.length===0);
 check('all 10 saved results visible to owner',(await member.c.from('quiz_submissions').select('id').eq('user_id',member.id)).data?.length===10);
} catch(e){console.error(e instanceof Error?e.message:'Unexpected QA failure');check('suite completes',false);}finally{
 for(const a of assets)await admin.from('resource_assets').upsert(a);
 for(const r of RESOURCES)if(!assets.some(a=>a.slug===r.slug))await admin.from('resource_assets').delete().eq('slug',r.slug).eq('org_id',org.id);
 for(const d of defs)await admin.from('quiz_definitions').upsert(d);
 if(paths.length)await admin.storage.from('free-resources').remove(paths);
 for(const id of uids){await admin.from('rate_limits').delete().eq('key',`portal-quiz:${id}`);for(const table of ['ghl_outbox','free_tools_consents','resource_drafts','quiz_submissions','org_members'] as const)await admin.from(table).delete().eq('user_id',id);await admin.from('profiles').delete().eq('id',id);await admin.auth.admin.deleteUser(id);}
}
for(const [n,v]of checks)console.log(`${v?'PASS':'FAIL'} ${n}`);console.log(`${checks.filter(v=>v[1]).length}/${checks.length} passed`);process.exit(checks.every(v=>v[1])?0:1);
