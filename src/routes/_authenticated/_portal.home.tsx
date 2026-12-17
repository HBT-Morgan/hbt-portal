import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Dashboard } from "@/components/portal/Dashboard";

const search = z.object({ welcome: z.coerce.string().optional(), next: z.string().optional() });

export const Route = createFileRoute("/_authenticated/_portal/home")({
  validateSearch: (s) => search.parse(s),
  head: () => ({
    meta: [
      { title: "Home | Healing Broken Trust Portal" },
      { name: "description", content: "Your courses, downloads, podcast and sessions in one place." },
      { property: "og:title", content: "Home | Healing Broken Trust Portal" },
      { property: "og:description", content: "Your courses, downloads, podcast and sessions in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrgHome,
});

function OrgHome() {
  const { welcome, next } = Route.useSearch();
  const router = useRouter();
  const [showWelcome, setShowWelcome] = useState(false);
  useEffect(() => {
    if (next && next.startsWith("/") && !next.startsWith("//")) { router.history.replace(next); return; }
    if (welcome === "1" && !sessionStorage.getItem("hbt-welcomed")) {
      sessionStorage.setItem("hbt-welcomed", "1");
      setShowWelcome(true);
    }
  }, [welcome, next, router]);
  return (
    <>
      {showWelcome && (
        <div className="border-b bg-card">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
             <p className="text-sm"><span className="font-semibold">Welcome to the Healing Broken Trust Portal.</span> Your free Podcast Library, Healing Guide, Guides &amp; Tools and Free Resources, 5 templates and 2 quizzes, are ready.</p>
            <button className="text-sm text-muted-foreground hover:text-foreground" onClick={() => setShowWelcome(false)}>Dismiss</button>
          </div>
        </div>
      )}
      <Dashboard />
    </>
  );
}
