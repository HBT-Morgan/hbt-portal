import { createFileRoute } from "@tanstack/react-router";
import { authSearch } from "@/lib/free-tools/catalog";
import { SignIn } from "@/components/portal/SignIn";

export const Route = createFileRoute("/")({
  validateSearch: authSearch,
  head: () => ({
    meta: [
      { title: "Healing Broken Trust Portal | Sign in" },
      { name: "description", content: "Sign in to MasterClass, Support Groups, 1 on 1 Sessions, and free tools from Healing Broken Trust." },
      { property: "og:title", content: "Healing Broken Trust Portal | Sign in" },
      { property: "og:description", content: "Sign in to MasterClass, Support Groups, 1 on 1 Sessions, and free tools from Healing Broken Trust." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignIn,
});
