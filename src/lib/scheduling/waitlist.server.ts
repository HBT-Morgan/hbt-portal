import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { listSlotsCore } from './booking.server';
type Admin = SupabaseClient<Database>;
export async function notifyWaitlist(admin: Admin, therapistId: string, send?: (email:string,data:{name:string;therapist:string},key:string)=>Promise<unknown>) {
  const { data: therapist } = await admin.from('therapists').select('id,display_name,active').eq('id',therapistId).single();
  if(!therapist?.active) return { notified:0 };
  const slots=await listSlotsCore(admin,therapistId,new Date(),new Date(Date.now()+14*86400e3)).catch(()=>[] as string[]);
  if(!slots.length) return { notified:0 };
  const { data: rows,error }=await admin.from('session_waitlist').select('*').eq('therapist_id',therapistId).eq('status','waiting').order('created_at').limit(5);
  if(error) throw error;
  let notified=0;
  for(const row of rows??[]) {
    const { data: profile }=await admin.from('profiles').select('email,first_name').eq('id',row.member_id).single();
    if(!profile || (!send && /^qa-.*@hbt\.example$/.test(profile.email))) continue;
    const timestamp=new Date().toISOString();
    const { data: claimed }=await admin.from('session_waitlist').update({status:'notified',notified_at:timestamp}).eq('id',row.id).eq('status','waiting').select('id').maybeSingle();
    if(!claimed) continue;
    try {
      const data={name:profile.first_name??'',therapist:therapist.display_name};
      if(send) await send(profile.email,data,`waitlist-${row.id}-${timestamp}`);
      // Each notified transition wakes its own recipient-specific email handler.
      notified++;
    } catch(error) { await admin.from('session_waitlist').update({status:'waiting',notified_at:null}).eq('id',row.id).eq('notified_at',timestamp); throw error; }
  }
  return {notified};
}
export async function deliverWaitlistNotification(admin: Admin,id:string,timestamp:string) {
 const {data:row}=await admin.from('session_waitlist').select('member_id,therapist_id,status,notified_at').eq('id',id).single();
 if(!row || row.status!=='notified' || !row.notified_at || new Date(row.notified_at).getTime()!==new Date(timestamp).getTime())return {sent:false};
 const [{data:profile},{data:therapist}]=await Promise.all([admin.from('profiles').select('email,first_name').eq('id',row.member_id).single(),admin.from('therapists').select('display_name').eq('id',row.therapist_id).single()]);
 if(!profile || /^qa-.*@hbt\.example$/.test(profile.email))return {sent:false};
 try {const {sendTemplateEmail}=await import('@/lib/email-templates/send-email');return await sendTemplateEmail('waitlist-available',profile.email,{templateData:{name:profile.first_name??'',therapist:therapist?.display_name??'your therapist'},idempotencyKey:`waitlist-${id}-${new Date(timestamp).toISOString()}`});}
 catch(error){await admin.from('session_waitlist').update({status:'waiting',notified_at:null}).eq('id',id).eq('notified_at',row.notified_at);throw error;}
}
