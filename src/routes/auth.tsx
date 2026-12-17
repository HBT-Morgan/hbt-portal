import { createFileRoute } from "@tanstack/react-router";
import { authSearch } from "@/lib/free-tools/catalog";
import { SignIn } from "@/components/portal/SignIn";

export const Route = createFileRoute("/auth")({
  validateSearch: authSearch,
  head: () => ({
    meta: [
      { title: "Sign in | Healing Broken Trust Portal" },
      { name: "description", content: "Sign in to the Healing Broken Trust Portal." },
      { property: "og:title", content: "Sign in | Healing Broken Trust Portal" },
      { property: "og:description", content: "Sign in to the Healing Broken Trust Portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignIn,
});
