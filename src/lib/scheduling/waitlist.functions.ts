import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { HBT_ORG_SLUG } from '@/lib/hbt';
async function access(context:{supabase:any;userId:string},therapistId?:string) {
  const {data:org}=await context.supabase.from('organizations').select('id').eq('slug',HBT_ORG_SLUG).single();
  if(!org) throw new Error('Forbidden');
  const [{data:admin},{data:member},{data:therapist}]=await Promise.all([context.supabase.rpc('is_org_admin',{_uid:context.userId,_org:org.id}),context.supabase.rpc('is_org_member',{_uid:context.userId,_org:org.id}),therapistId?context.supabase.rpc('is_therapist',{_uid:context.userId,_therapist:therapistId}):Promise.resolve({data:false})]);
  return {orgId:org.id as string,admin:!!admin,member:!!member,therapist:!!therapist};
}
export const savePreferredTherapist=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({therapistId:z.string().uuid(),memberId:z.string().uuid().optional()}).parse(v)).handler(async({data,context})=>{
  const a=await access(context);if(data.memberId?!a.admin:!a.member&&!a.admin)throw new Error('Forbidden');
  const memberId=data.memberId??context.userId;
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const [{data:t},{data:m}]=await Promise.all([supabaseAdmin.from('therapists').select('id').eq('id',data.therapistId).eq('org_id',a.orgId).eq('active',true).single(),supabaseAdmin.from('org_members').select('user_id').eq('org_id',a.orgId).eq('user_id',memberId).single()]);
  if(!t||!m)throw new Error('Therapist or member unavailable');
  const {error}=await supabaseAdmin.from('profiles').update({preferred_therapist_id:data.therapistId}).eq('id',memberId);if(error)throw error;return {ok:true};
});
export const joinWaitlist=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({therapistId:z.string().uuid(),days:z.array(z.number().int().min(1).max(7)).min(1).max(7),times:z.array(z.enum(['morning','afternoon','evening'])).min(1).max(3),note:z.string().trim().max(200).default('')}).parse(v)).handler(async({data,context})=>{
  const a=await access(context);if(!a.member)throw new Error('Forbidden');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {data:t}=await supabaseAdmin.from('therapists').select('id').eq('id',data.therapistId).eq('org_id',a.orgId).eq('active',true).single();if(!t)throw new Error('Therapist unavailable');
  const {data:limit}=await supabaseAdmin.rpc('hit_rate_limit',{_key:`waitlist:${context.userId}`,_limit:10,_window_seconds:3600});if(!limit)throw new Error('Please try again later');
  const {error}=await supabaseAdmin.from('session_waitlist').insert({org_id:a.orgId,member_id:context.userId,therapist_id:t.id,preferred_days:[...new Set(data.days)],preferred_times:[...new Set(data.times)],note:data.note});
  if(error&&error.code!=='23505')throw error;return {ok:true};
});
export const changeWaitlist=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({id:z.string().uuid(),action:z.enum(['cancelled','booked'])}).parse(v)).handler(async({data,context})=>{
  const a=await access(context);const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {data:row}=await supabaseAdmin.from('session_waitlist').select('member_id,org_id').eq('id',data.id).single();
  if(!row||row.org_id!==a.orgId||(!a.admin&&(data.action!=='cancelled'||row.member_id!==context.userId||!a.member)))throw new Error('Forbidden');
  const {error}=await supabaseAdmin.from('session_waitlist').update({status:data.action}).eq('id',data.id);if(error)throw error;return {ok:true};
});
export const notifyTherapistWaitlist=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(v=>z.object({therapistId:z.string().uuid()}).parse(v)).handler(async({data,context})=>{
  const a=await access(context,data.therapistId);if(!a.admin&&!a.therapist)throw new Error('Forbidden');
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {data:t}=await supabaseAdmin.from('therapists').select('org_id').eq('id',data.therapistId).single();if(t?.org_id!==a.orgId)throw new Error('Forbidden');
  const {notifyWaitlist}=await import('./waitlist.server');return notifyWaitlist(supabaseAdmin,data.therapistId);
});