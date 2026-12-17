import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { workshopSlug, publicWorkshop, publicWorkshopSchema } from '@/lib/workshop-website/dates';
async function handle(request: Request, slug: string) {
  const origin = request.headers.get('origin') ?? '';
  const headers = new Headers({ 'Vary': 'Origin', 'Cache-Control': 'no-store' });
  const parsed = workshopSlug.safeParse(slug);
  if (!parsed.success || origin.length > 300) return Response.json({ error: 'Invalid request' }, { status: 400, headers });
  try {
    const url = process.env['SUPABASE_URL'], key = process.env['SUPABASE_PUBLISHABLE_KEY'];
    if (!url || !key) throw new Error('Public client unavailable');
    const client = createClient<Database>(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_')) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } } });
    const { data, error } = await client.rpc('public_workshop_dates', { _slug: slug, _origin: origin });
    if (error) throw error;
    if (data && typeof data === 'object' && !Array.isArray(data) && data['error'] === 'origin_not_allowed') return Response.json({ error: 'Origin not allowed' }, { status: 403, headers });
    headers.set('Access-Control-Allow-Origin', origin); headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const validated = publicWorkshopSchema.safeParse(data);
    if (!validated.success) return Response.json({ error: 'Workshop not available' }, { status: 404, headers });
    headers.set('Cache-Control', 'public, max-age=240, stale-while-revalidate=60');
    return Response.json(publicWorkshop(validated.data), { headers });
  } catch { return Response.json({ error: 'Workshop dates temporarily unavailable' }, { status: 503, headers }); }
}
export const Route = createFileRoute('/api/public/workshops/$slug')({ server: { handlers: { GET: ({ request, params }) => handle(request, params.slug), OPTIONS: ({ request, params }) => handle(request, params.slug) } } });
