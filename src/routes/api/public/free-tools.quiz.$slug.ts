import { createFileRoute } from '@tanstack/react-router';
// Public, read-only quiz questions for the website widget. Origin-gated by the Free Tools allowed origins.
async function handle(request: Request, slug: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { getHbtOrgId } = await import('@/lib/ghl/service.server');
  const { FREE_TOOLS_ORIGINS } = await import('@/lib/free-tools/catalog');
  const origin = request.headers.get('origin') ?? '';
  const orgId = await getHbtOrgId(supabaseAdmin);
  const { data: s } = await supabaseAdmin.from('free_tools_settings').select('allowed_origins').eq('org_id', orgId).maybeSingle();
  const allowed = (s?.allowed_origins ?? FREE_TOOLS_ORIGINS).includes(origin);
  const headers: Record<string, string> = { 'Access-Control-Allow-Origin': allowed ? origin : 'null', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Vary': 'Origin', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
  if (!allowed) return new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const { publicQuiz } = await import('@/lib/free-tools/public-quiz.server');
  const quiz = await publicQuiz(supabaseAdmin, orgId, slug);
  if (!quiz) return new Response(JSON.stringify({ error: 'Quiz not available' }), { status: 404, headers });
  const { SMS_CONSENT, QUIZ_SAFETY_NOTICE } = await import('@/lib/free-tools/quiz');
  return new Response(JSON.stringify({ ...quiz, sms_consent: SMS_CONSENT, safety_notice: `${QUIZ_SAFETY_NOTICE} If you are thinking about harming yourself, call or text 988 (Suicide & Crisis Lifeline).` }), { status: 200, headers });
}
export const Route = createFileRoute('/api/public/free-tools/quiz/$slug')({
  server: { handlers: {
    GET: async ({ request, params }) => handle(request, params.slug),
    OPTIONS: async ({ request, params }) => handle(request, params.slug),
  } },
});
