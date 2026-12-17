import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { QuizSlug } from './catalog';
import { scoreQuiz, quizContactSchema, type QuizContact } from './quiz';
import { enqueue } from '@/lib/ghl/service.server';
export async function savePortalQuiz(member:SupabaseClient<Database>,admin:SupabaseClient<Database>,userId:string,slug:QuizSlug,answers:Record<string,string>,contact?:QuizContact) {
 const {data:org}=await member.from('organizations').select('id').eq('slug','healing-broken-trust').maybeSingle();
 if(!org || !(await member.rpc('has_free_resources_access',{_org:org.id})).data)throw new Error('Member access required');
 const {data:definition}=await member.from('quiz_definitions').select('questions').eq('org_id',org.id).eq('slug',slug).single();
 if(!definition)throw new Error('Quiz unavailable');
 const scored=scoreQuiz(slug,definition.questions,answers);
 if(slug==='emotional-affair-quiz'&&contact)throw new Error('Contact details are not collected for this quiz');
 const consent=slug==='communication-quiz'?quizContactSchema.parse(contact??{}):null;
 const rate=await admin.rpc('hit_rate_limit',{_key:`portal-quiz:${userId}`,_limit:25,_window_seconds:86400});
 if(rate.data!==true)throw new Error('Too many submissions. Try again tomorrow.');
 const saved=await admin.from('quiz_submissions').insert({org_id:org.id,user_id:userId,quiz_slug:slug,result_key:scored.result,score:scored.score,answers:scored.answers,answers_summary:scored.answers_summary,safety_concern:scored.safety_concern,source:'portal'}).select('id').single();
 if(saved.error)throw new Error('Result could not be saved');
 if(consent){
  const phone=consent.phone?`+1${consent.phone}`:null;
  const timestamp=consent.sms_optin?new Date().toISOString():null;
  const page_url='https://portal.healingbrokentrust.com/quizzes/communication-quiz';
  const record=await admin.from('free_tools_consents').insert({org_id:org.id,user_id:userId,phone,sms_optin:consent.sms_optin,sms_optin_at:timestamp,page_url});
  if(record.error)throw new Error('Consent could not be saved');
  if(phone){const update=await admin.from('profiles').update({phone,sms_optin:consent.sms_optin,sms_optin_at:timestamp,sms_consent_page_url:page_url}).eq('id',userId);if(update.error)throw new Error('Contact details could not be saved');}
 }
 await enqueue(admin,org.id,userId,'free_tool_claimed',{slug,result:scored.result,item_tag:`quiz: ${slug} ${scored.result}`},`portal-quiz:${saved.data.id}`);
 return {id:saved.data.id,result:scored.result};
}
