import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useOrg } from '@/lib/portal';
import { savePreferredTherapist } from '@/lib/scheduling/waitlist.functions';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
export function PreferredTherapist({ memberId }: { memberId?:string }) {
  const {org,userId}=useOrg();const id=memberId??userId;const qc=useQueryClient();const save=useServerFn(savePreferredTherapist);
  const {data}=useQuery({queryKey:['preferred-therapist',id],queryFn:async()=>{
    const [profile,therapists,last]=await Promise.all([supabase.from('profiles').select('preferred_therapist_id').eq('id',id).single(),supabase.from('therapists').select('id,display_name').eq('org_id',org.id).eq('active',true).order('display_name'),supabase.from('sessions').select('therapist_id').eq('member_user_id',id).eq('status','completed').order('starts_at',{ascending:false}).limit(1).maybeSingle()]);
    const preferred=profile.data?.preferred_therapist_id??last.data?.therapist_id;
    if(!profile.data?.preferred_therapist_id&&preferred&&therapists.data?.some(t=>t.id===preferred))await save({data:{therapistId:preferred,...(memberId?{memberId}:{})}});
    return {preferred,therapists:therapists.data??[]};
  }});
  return <div className="space-y-2"><Label>Your therapist</Label><Select value={data?.preferred??''} onValueChange={async therapistId=>{try{await save({data:{therapistId,...(memberId?{memberId}:{})}});await Promise.all([qc.invalidateQueries({queryKey:['preferred-therapist',id]}),qc.invalidateQueries({queryKey:['waitlist-preferred',id]})]);}catch{toast.error('Could not save your therapist');}}}><SelectTrigger><SelectValue placeholder="Choose a therapist"/></SelectTrigger><SelectContent>{data?.therapists.map(t=><SelectItem key={t.id} value={t.id}>{t.display_name}</SelectItem>)}</SelectContent></Select></div>;
}