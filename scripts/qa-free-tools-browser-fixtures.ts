import {createClient} from '@supabase/supabase-js';
import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {handleIntake} from '../src/lib/free-tools/intake.server';
import {sha256} from '../src/lib/security.server';
const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY,anon=process.env.VITE_SUPABASE_PUBLISHABLE_KEY??process.env.SUPABASE_PUBLISHABLE_KEY;
if(!url||!key||!anon)throw new Error('Credentials unavailable');
const admin=createClient(url,key,{auth:{persistSession:false}});
const file='/tmp/browser/free-tools/session.json';
if(process.argv[2]==='cleanup'){
 const {readFileSync}=await import('node:fs');const d=JSON.parse(readFileSync(file,'utf8'));
 for(const table of ['ghl_outbox','free_tools_deliveries','resource_access','resource_drafts','quiz_submissions','org_members'])await admin.from(table).delete().eq('user_id',d.uid);
 await admin.from('rate_limits').delete().in('key',[`portal-quiz:${d.uid}`,...(d.rateKeys??[])]);
 await admin.from('profiles').delete().eq('id',d.uid);await admin.auth.admin.deleteUser(d.uid);console.log('Browser fixture removed');
}else{
 const org=(await admin.from('organizations').select('id').eq('slug','healing-broken-trust').single()).data;if(!org)throw new Error('No org');
 const email=`qa-ft-browser-${randomBytes(5).toString('hex')}@hbt.example`,pw=randomBytes(18).toString('hex')+'Aa1!';
 const u=(await admin.auth.admin.createUser({email,password:pw,email_confirm:true,user_metadata:{first_name:'QA',last_name:'Resource'}})).data.user;if(!u)throw new Error('No fixture');
 await admin.from('profiles').upsert({id:u.id,email,first_name:'QA'});await admin.from('org_members').insert({org_id:org.id,user_id:u.id,role:'member'});
 // No website claims: all member templates must remain available.
 const rateKeys:string[]=[],destinations:string[]=[];
 for(const quiz of ['emotional-affair-quiz','communication-quiz']) {
  const ip=`qa-ft-browser-${u.id}-${quiz}`;rateKeys.push(`ft-ip:${await sha256(`ft-ip:${ip}`)}`);
  const payload={form_type:'quiz',quiz,quiz_result:quiz==='emotional-affair-quiz'?'some-signs':'pursue-withdraw',...(quiz==='emotional-affair-quiz'?{quiz_score:8}:{safety_concern:true,q2:'Runs from it'}),q1:quiz==='emotional-affair-quiz'?'True':'Handle it head on',answers_summary:'1. QA website answer',first_name:'QA',last_name:'Resource',full_name:'QA Resource',email,source:'free-tools',page_url:'https://healingbrokentrust.com/free-tools',submitted_at:new Date().toISOString()};
  const response=await handleIntake(new Request('http://localhost:8080/api/public/free-tools/intake',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://healingbrokentrust.com','cf-connecting-ip':ip},body:JSON.stringify(payload)}),admin);
  const body=await response.json() as {redirect_url?:string};if(!response.ok||!body.redirect_url)throw new Error('Website fixture intake failed');
  const destination=new URL(body.redirect_url).searchParams.get('next');if(destination!==`/results/${quiz}`)throw new Error('Website quiz must land on saved result');destinations.push(destination);
 }
 rateKeys.push(`ft-email:${await sha256(`ft-email:${email}`)}`);
 const c=createClient(url,anon,{auth:{persistSession:false}});const s=await c.auth.signInWithPassword({email,password:pw});if(!s.data.session)throw new Error('No session');
 writeFileSync(file,JSON.stringify({uid:u.id,rateKeys,destinations,session:s.data.session,storageKey:`sb-${new URL(process.env.VITE_SUPABASE_URL??url).hostname.split('.')[0]}-auth-token`}),{mode:0o600});console.log('Disposable browser fixture ready');
}
