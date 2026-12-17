import { createFileRoute } from '@tanstack/react-router';
import { createClient } from '@supabase/supabase-js';
export const Route = createFileRoute('/api/public/guide/file')({ server: { handlers: { POST: async ({ request }) => {
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return new Response('Forbidden', { status: 403 });
  const url = process.env['SUPABASE_URL']; const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) return new Response('Unavailable', { status: 503 });
  const client = createClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: user } = await client.auth.getUser(token);
  if (!user.user) return new Response('Forbidden', { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id)) return new Response('Invalid request', { status: 400 });
  try { const { authorizeGuideFile } = await import('@/lib/mend/files.server'); return Response.json(await authorizeGuideFile(client, user.user.id, body.id), { headers: { 'Cache-Control': 'no-store' } }); }
  catch { return new Response('Forbidden', { status: 403 }); }
} } } });