import { createFileRoute } from '@tanstack/react-router';
import { WORKSHOP_DATES_JS } from '@/lib/workshop-website/widget';
export const Route = createFileRoute('/widget/workshop-dates.js')({ server: { handlers: { GET: () => new Response(WORKSHOP_DATES_JS, { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } }) } } });
