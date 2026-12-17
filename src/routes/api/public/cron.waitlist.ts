import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';
export const Route = createFileRoute('/api/public/cron/waitlist')({server:{handlers:{POST:async({request})=>{
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const token=request.headers.get('x-cron-token');
 if(token){const {data:ok}=await supabaseAdmin.rpc('verify_cron_token',{_name:'ghl_outbox',_token:token});if(!ok)return new Response('Forbidden',{status:403});}
 else {const denied=await authenticateCronRequest(request);if(denied)return denied;}
 const body=await request.json().catch(()=>({}));
 const {notifyWaitlist}=await import('@/lib/scheduling/waitlist.server');
 try {
   const {data:reset,error}=await supabaseAdmin.rpc('reset_waitlist_notifications');if(error)throw error;
   let query=supabaseAdmin.from('session_waitlist').select('therapist_id').eq('status','waiting');
   if(body.therapistId){if(typeof body.therapistId!=='string'||!/^[0-9a-f-]{36}$/.test(body.therapistId))return new Response('Invalid',{status:400});query=query.eq('therapist_id',body.therapistId);}
   const {data:rows}=await query;let notified=0;
   for(const id of new Set((rows??[]).map(r=>r.therapist_id)))notified+=(await notifyWaitlist(supabaseAdmin,id)).notified;
   await supabaseAdmin.rpc('record_job_run',{_job:'session_waitlist',_ok:true,_result:{reset,notified},_trigger:body.therapistId?'availability':'schedule'});
   return Response.json({ok:true,reset,notified});
 }catch{await supabaseAdmin.rpc('record_job_run',{_job:'session_waitlist',_ok:false,_result:{error:'Waiting list processing failed'},_trigger:'schedule'});return new Response('Processing failed',{status:500});}
}}}});