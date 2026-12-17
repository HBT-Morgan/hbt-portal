import { createFileRoute } from "@tanstack/react-router";
import { WIDGET_JS } from "@/lib/guide/widget-script";

/** Public embed script for the Healing Guide website widget. Public by design; the widget key is an identifier, not a secret. */
export const Route = createFileRoute("/widget/healing-guide.js")({
  server: {
    handlers: {
      GET: async () =>
        new Response(WIDGET_JS, {
          headers: {
            "content-type": "text/javascript; charset=utf-8",
            "access-control-allow-origin": "*",
            "cache-control": "public, max-age=300",
          },
        }),
    },
  },
});
