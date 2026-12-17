import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMemberAccess } from "@/lib/access";
import { useOrg } from "@/lib/portal";
import { Cover, ItemCard } from "@/components/portal/LockedCard";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/_portal/guides/")({
  head: () => ({
    meta: [
      { title: "Guides & Tools | Healing Broken Trust Portal" },
      { name: "description", content: "Your resource library." },
      { property: "og:title", content: "Guides & Tools" },
      { property: "og:description", content: "Your resource library." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Guides,
});

function Guides() {
  const { org, userId, modules } = useOrg();
  const access = useMemberAccess(org.id, userId);
  const { data } = useQuery({
    queryKey: ["collections", org.id],
    queryFn: async () => (await supabase.from("download_collections").select("*").eq("org_id", org.id).eq("published", true).order("position")).data ?? [],
  });
  if (!modules.downloads.enabled) return <main className="p-10 text-muted-foreground">Guides &amp; Tools are not available in this portal.</main>;
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-3xl font-semibold sm:text-4xl">Guides &amp; Tools</h1>
      <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {data?.length === 0 && <p className="text-muted-foreground">No downloads yet.</p>}
        {data?.map((c) => {
          const unlocked = c.access === "free" || !!access.data?.collections.has(c.id);
          const product = access.data?.productForCollection(c.id);
          return (
            <ItemCard key={c.id} title={c.title} description={c.description} image={<Cover url={c.cover_url} label={c.title} />}
              locked={!unlocked} priceText={product?.price_text} purchaseUrl={product?.purchase_url}
              action={<Button asChild className="w-full"><Link to="/guides/$collectionId" params={{ collectionId: c.id }}>Open</Link></Button>} />
          );
        })}
      </div>
    </main>
  );
}
