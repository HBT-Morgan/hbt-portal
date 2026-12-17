import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
export const Route=createFileRoute('/api/public/waitlist/notify')({server:{handlers:{POST:async({request})=>{
 const token=request.headers.get('x-cron-token');if(!token)return new Response('Forbidden',{status:403});
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const {data:ok}=await supabaseAdmin.rpc('verify_cron_token',{_name:'ghl_outbox',_token:token});if(!ok)return new Response('Forbidden',{status:403});
 const parsed=z.object({id:z.string().uuid(),notifiedAt:z.string().datetime({offset:true})}).safeParse(await request.json().catch(()=>null));if(!parsed.success)return new Response('Invalid',{status:400});
 try{const {deliverWaitlistNotification}=await import('@/lib/scheduling/waitlist.server');return Response.json(await deliverWaitlistNotification(supabaseAdmin,parsed.data.id,parsed.data.notifiedAt));}
 catch{return new Response('Delivery failed',{status:500});}
}}}});