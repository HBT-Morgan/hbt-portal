import { createFileRoute } from "@tanstack/react-router";
import { Library } from "@/components/portal/Library";

export const Route = createFileRoute("/_authenticated/_portal/masterclass/")({
  head: () => ({
    meta: [
      { title: "MasterClass | Healing Broken Trust Portal" },
      { name: "description", content: "Your Healing Broken Trust MasterClass library." },
      { property: "og:title", content: "MasterClass" },
      { property: "og:description", content: "Your Healing Broken Trust MasterClass library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <Library showGreeting={false} />,
});
