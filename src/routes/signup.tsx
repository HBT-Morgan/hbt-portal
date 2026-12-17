import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SignUp } from "@/components/portal/SignUp";

const search = z.object({
  email: z.string().optional(),
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  next: z.string().optional(),
});

export const Route = createFileRoute("/signup")({
  validateSearch: (s) => search.parse(s),
  head: () => ({
    meta: [
      { title: "Create your free account | Healing Broken Trust Portal" },
      { name: "description", content: "Create a free Healing Broken Trust Portal account for the podcast library, Healing Guide and free guides." },
      { property: "og:title", content: "Create your free account | Healing Broken Trust Portal" },
      { property: "og:description", content: "Create a free Healing Broken Trust Portal account for the podcast library, Healing Guide and free guides." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignUpRoute,
});

function SignUpRoute() {
  const search = Route.useSearch();
  return <SignUp prefill={search} />;
}
