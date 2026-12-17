import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/api/public/free-tools/intake')({
  server: { handlers: {
    POST: async ({ request }) => { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); const { handleIntake } = await import('@/lib/free-tools/intake.server'); return handleIntake(request, supabaseAdmin); },
    OPTIONS: async ({ request }) => { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); const { handleIntake } = await import('@/lib/free-tools/intake.server'); return handleIntake(request, supabaseAdmin); },
  } },
});
