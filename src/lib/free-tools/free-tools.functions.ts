import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { FREE_TOOLS_ORIGINS, RESOURCE_SLUGS } from './catalog';
import { validateQuestions, quizContactSchema } from './quiz';
export const freeResourceUrl = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ slug: z.enum(RESOURCE_SLUGS), kind: z.enum(['pdf','audio']) }).parse(d))
  .handler(async ({ context, data }) => {
    const { data: org } = await context.supabase.from('organizations').select('id').eq('slug','healing-broken-trust').maybeSingle();
    if (!org || !(await context.supabase.rpc('has_free_resources_access',{_org:org.id})).data) throw new Error('Member access required');
    const { data: asset } = await context.supabase.from('resource_assets').select('pdf_path,audio_path').eq('slug', data.slug).eq('org_id', org.id).maybeSingle();
    const path = data.kind === 'pdf' ? asset?.pdf_path : asset?.audio_path;
    if (!path || !path.startsWith(`${org.id}/${data.slug}/`)) throw new Error('File not available');
    const r = await context.supabase.storage.from('free-resources').createSignedUrl(path, 300);
    if (r.error) throw new Error('File not available');
    return r.data.signedUrl;
  });
async function adminContext(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from('organizations').select('id').eq('slug','healing-broken-trust').single();
  if (!org || !(await context.supabase.rpc('is_org_admin', { _uid: context.userId, _org: org.id })).data) throw new Error('Forbidden');
  return org.id as string;
}
export const freeToolsSettings = createServerFn({ method:'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const org = await adminContext(context);
  const { data } = await context.supabase.from('free_tools_settings').select('webhook_url,allowed_origins').eq('org_id',org).maybeSingle();
  return data ?? { webhook_url:'', allowed_origins: FREE_TOOLS_ORIGINS };
});
const publicHttps = z.string().trim().max(2000).refine(v => { if (!v) return true; try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && u.port === '' && ['services.leadconnectorhq.com','services.msgsndr.com','hooks.leadconnectorhq.com','hooks.msgsndr.com'].includes(u.hostname); } catch { return false; } }, 'Use a GoHighLevel inbound webhook HTTPS URL');
export const saveFreeToolsSettings = createServerFn({ method:'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ webhook_url: publicHttps, allowed_origins: z.array(z.string().trim().url().max(200).refine(v => { try { const u = new URL(v); return u.protocol === 'https:' && u.origin === v; } catch { return false; } })).min(1).max(20) }).parse(d))
  .handler(async ({ context, data }) => {
    const org = await adminContext(context);
    const r = await context.supabase.from('free_tools_settings').upsert({org_id:org,...data,updated_at:new Date().toISOString()});
    if (r.error) throw new Error('Settings could not be saved');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); const { audit } = await import('@/lib/security.server');
    await audit(supabaseAdmin,{actorId:context.userId,action:'settings.change',recordType:'free_tools_settings'});
    return {ok:true};
  });

const quizSlug = z.enum(['emotional-affair-quiz','communication-quiz']);
export const saveQuizDefinition = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
 .inputValidator((d:unknown)=>z.object({slug:quizSlug,questions:z.unknown(),is_placeholder:z.boolean()}).parse(d))
 .handler(async({context,data})=>{
   const org=await adminContext(context);const questions=validateQuestions(data.slug,data.questions);
   const r=await context.supabase.from('quiz_definitions').upsert({org_id:org,slug:data.slug,questions,is_placeholder:data.is_placeholder,updated_at:new Date().toISOString()});
   if(r.error)throw new Error('Questions could not be saved');
   const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const {audit}=await import('@/lib/security.server');
   await audit(supabaseAdmin,{actorId:context.userId,action:'settings.change',recordType:'quiz_definitions'});
   return {ok:true};
 });
export const submitPortalQuiz = createServerFn({method:'POST'}).middleware([requireSupabaseAuth])
 .inputValidator((d:unknown)=>z.object({slug:quizSlug,answers:z.record(z.string().max(100)).refine(a=>Object.keys(a).length<=100),contact:quizContactSchema.optional()}).parse(d))
 .handler(async({context,data})=>{
   const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
   const {savePortalQuiz}=await import('./quiz.server');
   return savePortalQuiz(context.supabase,supabaseAdmin,context.userId,data.slug,data.answers,data.contact);
 });

export const sendFreeToolsTest = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
 .inputValidator((d: unknown) => z.object({ payload: z.record(z.unknown()) }).parse(d))
 .handler(async ({ context, data }) => {
   const org = await adminContext(context);
   const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
   const { handleIntake } = await import('./intake.server');
   const { data: s } = await context.supabase.from('free_tools_settings').select('allowed_origins').eq('org_id', org).maybeSingle();
   const origin: string = (s?.allowed_origins ?? FREE_TOOLS_ORIGINS)[0] ?? FREE_TOOLS_ORIGINS[0] ?? '';
   const res = await handleIntake(new Request('https://portal.healingbrokentrust.com/api/public/free-tools/intake', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ ...data.payload, is_test: true }) }), supabaseAdmin);
   return { status: res.status, body: await res.text() };
 });
