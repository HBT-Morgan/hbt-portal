import { useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { listSlots } from '@/lib/scheduling/sessions.functions';
import { joinWaitlist,changeWaitlist } from '@/lib/scheduling/waitlist.functions';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
export const WAITLIST_DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
export function SessionWaitlist() {
 const {userId}=useOrg();const qc=useQueryClient();const slots=useServerFn(listSlots);const join=useServerFn(joinWaitlist);const leave=useServerFn(changeWaitlist);
 const [open,setOpen]=useState(false);const [days,setDays]=useState<number[]>([]);const [times,setTimes]=useState<('morning'|'afternoon'|'evening')[]>([]);const [note,setNote]=useState('');const [busy,setBusy]=useState(false);
 const {data:preferred}=useQuery({queryKey:['waitlist-preferred',userId],queryFn:async()=>{const {data}=await supabase.from('profiles').select('preferred_therapist_id').eq('id',userId).single();return {preferred:data?.preferred_therapist_id};}});
 const therapistId=preferred?.preferred;
 const {data}=useQuery({queryKey:['my-waitlist',userId,therapistId],enabled:!!therapistId,queryFn:async()=>{
   if(!therapistId)return null;
   const [entry,available,t]=await Promise.all([supabase.from('session_waitlist').select('*').eq('member_id',userId).eq('therapist_id',therapistId).in('status',['waiting','notified']).maybeSingle(),slots({data:{therapistId,from:new Date().toISOString(),to:new Date(Date.now()+14*86400e3).toISOString()}}),supabase.from('therapists').select('display_name').eq('id',therapistId).single()]);
   return {entry:entry.data,noSlots:available.ok&&available.data.length===0,name:t.data?.display_name};
 }});
 if(!therapistId||!data)return null;
 const entryId = data.entry?.id;
 const refresh=()=>qc.invalidateQueries({queryKey:['my-waitlist']});
 return <section className="mt-6 border-t pb-20 pt-6 sm:pb-0"><h2 className="font-display text-2xl">Waiting list</h2>{data.entry?<div className="mt-3 space-y-3"><p className="text-sm">You’re on {data.name}’s waiting list{data.entry.status==='notified'?'. A time is available':''}.</p><p className="text-sm text-muted-foreground">{data.entry.preferred_days.map(d=>WAITLIST_DAYS[d-1]).join(', ')} · {data.entry.preferred_times.join(', ')}</p><Button variant="outline" disabled={busy} onClick={async()=>{if(!entryId)return;setBusy(true);try{await leave({data:{id:entryId,action:'cancelled'}});await refresh();toast.success('Left the waiting list');}catch{toast.error('Could not leave the waiting list');}finally{setBusy(false);}}}>Leave the waiting list</Button></div>:<><Button className="mt-3" variant="outline" onClick={()=>setOpen(!open)}>{data.noSlots?'Join the waiting list':'Need something sooner?'}</Button>{(open||data.noSlots)&&<form className="mt-4 space-y-4" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await join({data:{therapistId,days,times,note}});await refresh();setOpen(false);toast.success('Joined the waiting list');}catch(err){toast.error(err instanceof Error?err.message:'Could not join');}finally{setBusy(false);}}}><p className="text-sm text-muted-foreground">Joining is free. Booking uses 1 of your sessions.</p><fieldset><legend className="mb-2 text-sm font-semibold">Preferred days</legend><div className="flex flex-wrap gap-4">{WAITLIST_DAYS.map((day,i)=><Label key={day} className="flex items-center gap-2"><Checkbox checked={days.includes(i+1)} onCheckedChange={v=>setDays(v?[...days,i+1]:days.filter(d=>d!==i+1))}/>{day}</Label>)}</div></fieldset><fieldset><legend className="mb-2 text-sm font-semibold">Preferred time of day</legend><div className="flex flex-wrap gap-4">{(['morning','afternoon','evening'] as const).map(time=><Label key={time} className="flex items-center gap-2 capitalize"><Checkbox checked={times.includes(time)} onCheckedChange={v=>setTimes(v?[...times,time]:times.filter(t=>t!==time))}/>{time}</Label>)}</div></fieldset><Label htmlFor="waitlist-note">Scheduling note (optional)</Label><Textarea id="waitlist-note" maxLength={200} value={note} onChange={e=>setNote(e.target.value)} placeholder="Scheduling preferences only, no therapy or medical details"/><Button disabled={busy||!days.length||!times.length}>Join the waiting list</Button></form>}</>}</section>;
}