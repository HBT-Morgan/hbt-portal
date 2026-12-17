// Free Tools content: real bodies for all five resources, 7 result drafts readable by matching submitters, member drafts, is_test intake has no side effects. Self-cleaning.
import {createClient} from '@supabase/supabase-js';
import {randomBytes} from 'node:crypto';
import {handleIntake} from '../src/lib/free-tools/intake.server';
import {blocks,draftKey,RESOURCES,QUIZZES} from '../src/lib/free-tools/catalog';
const url=process.env.SUPABASE_URL!,key=process.env.SUPABASE_SERVICE_ROLE_KEY!,anon=(process.env.VITE_SUPABASE_PUBLISHABLE_KEY??process.env.SUPABASE_PUBLISHABLE_KEY)!;
const admin=createClient(url,key,{auth:{persistSession:false}});
let pass=0,fail=0;const check=(n:string,ok:boolean)=>{ok?pass++:fail++;console.log(`${ok?'PASS':'FAIL'} ${n}`);};
const org=(await admin.from('organizations').select('id').eq('slug','healing-broken-trust').single()).data!;
const email=`qa-ftc-${randomBytes(5).toString('hex')}@hbt.example`,pw=randomBytes(18).toString('hex')+'Aa1!';
const u=(await admin.auth.admin.createUser({email,password:pw,email_confirm:true})).data.user!;
try{
 await admin.from('profiles').upsert({id:u.id,email,first_name:'QA'});await admin.from('org_members').insert({org_id:org.id,user_id:u.id,role:'member'});
 const c=createClient(url,anon,{auth:{persistSession:false}});await c.auth.signInWithPassword({email,password:pw});
 for(const r of RESOURCES){const a=(await c.from('resource_assets').select('body,pdf_path').eq('org_id',org.id).eq('slug',r.slug).single()).data;const b=blocks(a?.body);
  check(`${r.slug}: member sees full body`,b.length>=4&&!JSON.stringify(b).includes('Content coming soon'));
  check(`${r.slug}: no em/en dash`,!/[\u2014\u2013]/.test(JSON.stringify(b)));
  check(`${r.slug}: has discovery CTA`,b.some(x=>x.kind==='cta'));
  check(`${r.slug}: no email-follow-up copy`,!/check your email|email you the next|Word version/i.test(JSON.stringify(b)));}
 const kids=blocks((await c.from('resource_assets').select('body').eq('slug','talking-to-children').single()).data?.body);
 check('children: 7 private reflection fields',kids.filter(b=>b.prompt).length===7);
 const apology=blocks((await c.from('resource_assets').select('body').eq('slug','apology-template').single()).data?.body);
 check('apology: Parts 1-5 keep stable draft keys 1..5',apology.filter(b=>b.prompt).map((b,i)=>draftKey(b,i)).join()==='1,2,3,4,5');
 const letter=blocks((await c.from('resource_assets').select('body').eq('slug','affair-partner-letter').single()).data?.body);
 check('letter: prefilled body ends with [Your Name]',letter.find(b=>b.kind==='letter')?.text?.trim().endsWith('[Your Name]')===true);
 const save=await c.from('resource_drafts').upsert({org_id:org.id,user_id:u.id,resource_slug:'talking-to-children',content:{c1:'my child knows QA'}},{onConflict:'user_id,resource_slug'});
 check('member saves private draft',!save.error);
 const other=createClient(url,anon,{auth:{persistSession:false}});check('signed-out cannot read drafts',((await other.from('resource_drafts').select('content').eq('user_id',u.id)).data??[]).length===0);
 const all=(await admin.from('quiz_result_content').select('quiz_slug,result_key,title,body,is_draft').eq('org_id',org.id)).data??[];
 for(const q of QUIZZES)for(const o of q.outcomes){const row=all.find(r=>r.quiz_slug===q.slug&&r.result_key===o);const b=blocks(row?.body);
  check(`${q.slug}/${o}: title, paragraph, bullets, CTA`,!!row?.title&&b.some(x=>x.text&&!x.kind)&&b.some(x=>(x.items?.length??0)>=3)&&b.some(x=>x.kind==='cta'));
  check(`${q.slug}/${o}: marked draft, no diagnosis, no dash`,row?.is_draft===true&&!/diagnos|you have an? (emotional )?affair/i.test(JSON.stringify(b))&&!/[\u2014\u2013]/.test(JSON.stringify(row)));}
 await admin.from('quiz_submissions').insert({org_id:org.id,user_id:u.id,quiz_slug:'communication-quiz',result_key:'withdraw-withdraw',answers:{},answers_summary:''});
 const mine=(await c.from('quiz_result_content').select('result_key').eq('quiz_slug','communication-quiz')).data??[];
 check('member reads only own outcome copy',mine.length===1&&mine[0]?.result_key==='withdraw-withdraw');
 const testEmail=`qa-ftc-test-${randomBytes(4).toString('hex')}@hbt.example`;
 const res=await handleIntake(new Request('http://localhost/api/public/free-tools/intake',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://healingbrokentrust.com'},body:JSON.stringify({form_type:'template',lead_magnet:'first-steps',first_name:'QA',last_name:'T',full_name:'QA T',email:testEmail,source:'free-tools',page_url:'https://healingbrokentrust.com/free-tools',submitted_at:new Date().toISOString(),is_test:true})}),admin);
 const body=await res.json() as {status?:string;would_redirect_to?:string};
 check('is_test intake returns test_ok',res.status===200&&body.status==='test_ok'&&body.would_redirect_to?.endsWith('/resources/first-steps')===true);
 check('is_test intake creates no account',!(await admin.rpc('free_tool_auth_lookup',{_email:testEmail})).data);
 const bad=await handleIntake(new Request('http://localhost/x',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://evil.example'},body:'{"is_test":true}'}),admin);
 check('is_test still enforces origin',bad.status===403);
}finally{
 for(const t of ['resource_drafts','quiz_submissions','org_members','ghl_outbox'])await admin.from(t).delete().eq('user_id',u.id);
 await admin.from('profiles').delete().eq('id',u.id);await admin.auth.admin.deleteUser(u.id);
}
console.log(`${pass}/${pass+fail} passed`);if(fail)process.exit(1);
