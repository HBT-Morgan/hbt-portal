import { createFileRoute } from "@tanstack/react-router";
import { QUIZ_WIDGET_JS } from "@/lib/free-tools/quiz-widget-script";

/** Public embed script for the website quiz widget. Questions are fetched from an origin-gated endpoint. */
export const Route = createFileRoute("/widget/quiz.js")({
  server: { handlers: { GET: async () => new Response(QUIZ_WIDGET_JS, { headers: { "content-type": "text/javascript; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } }) } },
});
