import { describe, expect, it } from 'vitest';
import { withSecurityHeaders } from '../src/server';
const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://heal.healingbrokentrust.com', 'Cache-Control': 'public, max-age=240, stale-while-revalidate=60' };
describe('public workshop cache boundary', () => {
 it('only successful origin-gated workshop GETs keep five-minute cache policy', () => { const r = withSecurityHeaders(new Request('https://portal.healingbrokentrust.com/api/public/workshops/live-couples-workshop'), new Response('{}', { headers })); expect(r.headers.get('Cache-Control')).toBe(headers['Cache-Control']); expect(r.headers.has('Pragma')).toBe(false); });
 it.each(['/api/public/guide/session','/_serverFn/private','/api/public/workshops/slug/extra'])('other APIs remain uncached: %s', path => { const r = withSecurityHeaders(new Request(`https://portal.healingbrokentrust.com${path}`), new Response('{}', { headers })); expect(r.headers.get('Cache-Control')).toBe('no-store'); });
 it('failed, non-GET and session-bearing responses remain uncached', () => { const url = 'https://portal.healingbrokentrust.com/api/public/workshops/live-couples-workshop'; for (const [method,status,cookies] of [['GET',403,false],['POST',200,false],['GET',200,true]] as const) { const r = withSecurityHeaders(new Request(url, { method }), new Response('{}', { status, headers: { ...headers, ...(cookies ? { 'Set-Cookie': 'qa=private' } : {}) } })); expect(r.headers.get('Cache-Control')).toBe('no-store'); } });
});
