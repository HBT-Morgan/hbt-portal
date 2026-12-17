import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { notifyTherapistWaitlist,changeWaitlist } from '@/lib/scheduling/waitlist.functions';
import { Button } from '@/components/ui/button';
import { WAITLIST_DAYS } from './SessionWaitlist';
type QueueRow={id:string;therapist_id:string;client_name:string|null;created_at:string;preferred_days:number[];preferred_times:string[];status:string;note?:string;therapist_name?:string};
export function WaitlistQueue({therapistId}:{therapistId?:string}) {
 const qc=useQueryClient();const notify=useServerFn(notifyTherapistWaitlist);const change=useServerFn(changeWaitlist);
 const {data}=useQuery({queryKey:['waitlist-queue',therapistId],queryFn:async():Promise<QueueRow[]>=>{
   if(therapistId){const r=await supabase.rpc('therapist_waitlist');if(r.error)throw r.error;return r.data??[];}
   const r=await supabase.from('session_waitlist').select('*,profiles!session_waitlist_member_id_fkey(first_name,last_name),therapists!session_waitlist_therapist_id_fkey(display_name)').order('created_at');if(r.error)throw r.error;
   return (r.data??[]).map(w=>({...w,client_name:[w.profiles?.first_name,w.profiles?.last_name].filter(Boolean).join(' '),therapist_name:w.therapists?.display_name??'Therapist'}));
 }});
 const groups=new Map<string,QueueRow[]>();for(const row of data??[])groups.set(row.therapist_id,[...(groups.get(row.therapist_id)??[]),row]);
 async function run(fn:()=>Promise<unknown>){try{await fn();await qc.invalidateQueries({queryKey:['waitlist-queue']});}catch{toast.error('Could not update the waiting list');}}
 return <section className="mt-8 space-y-4"><h2 className="font-display text-2xl">Waiting list</h2>{!data?.length&&<p className="text-sm text-muted-foreground">No one is on the waiting list.</p>}{[...groups].map(([id,rows])=><div key={id} className="border-t pt-4"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{therapistId?'Your queue':rows[0]?.therapist_name}</h3><Button variant="outline" size="sm" onClick={()=>run(async()=>{const r=await notify({data:{therapistId:id}});toast.success(r.notified?`${r.notified} notified`:'No open times or waiting entries');})}>{therapistId?'Notify':'Notify now'}</Button></div><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-muted-foreground"><th className="p-2">Member</th><th className="p-2">Waiting since</th><th className="p-2">Preferences</th>{!therapistId&&<th className="p-2">Note</th>}<th className="p-2">Status</th>{!therapistId&&<th className="p-2">Actions</th>}</tr></thead><tbody>{rows.map(row=><tr key={row.id} className="border-b"><td className="p-2">{row.client_name||'Member'}</td><td className="p-2">{new Date(row.created_at).toLocaleDateString()}</td><td className="p-2">{row.preferred_days.map(d=>WAITLIST_DAYS[d-1]).join(', ')}<br/>{row.preferred_times.join(', ')}</td>{!therapistId&&<td className="p-2">{row.note||'-'}</td>}<td className="p-2 capitalize">{row.status}</td>{!therapistId&&<td className="p-2">{['waiting','notified'].includes(row.status)&&<div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>run(()=>change({data:{id:row.id,action:'booked'}}))}>Mark booked</Button><Button variant="ghost" size="sm" onClick={()=>run(()=>change({data:{id:row.id,action:'cancelled'}}))}>Remove</Button></div>}</td>}</tr>)}</tbody></table></div></div>)}</section>;
}