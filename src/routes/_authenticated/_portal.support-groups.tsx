import { createFileRoute } from "@tanstack/react-router";
import { useMemberAccess } from "@/lib/access";
import { useOrg } from "@/lib/portal";
import { EventCard, useEvents } from "@/components/portal/Events";

export const Route = createFileRoute("/_authenticated/_portal/support-groups")({
  head: () => ({
    meta: [
      { title: "Support Groups | Healing Broken Trust Portal" },
      { name: "description", content: "Support groups, workshops and intensives." },
      { property: "og:title", content: "Support Groups | Healing Broken Trust Portal" },
      { property: "og:description", content: "Support groups, workshops and intensives." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EventsPage,
});

function EventsPage() {
  const { org, userId } = useOrg();
  const a = useMemberAccess(org.id, userId).data;
  const { data } = useEvents(org.id);
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-3xl font-semibold sm:text-4xl">Support Groups</h1>
      <p className="mt-2 text-muted-foreground">Support groups, live workshops and intensives included with your program. Three weekly small groups (couples, betrayed, unfaithful), led by HBT therapists and coaches.</p>
      {!data && <p className="mt-8 text-muted-foreground">Loading…</p>}
      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((e) => {
          const p = a?.productForEvent(e.id);
          return <EventCard key={e.id} e={e} unlocked={!!a?.events.has(e.id)} priceText={p?.price_text} purchaseUrl={p?.purchase_url} />;
        })}
        {data?.length === 0 && <p className="text-muted-foreground">No support groups yet.</p>}
      </div>
    </main>
  );
}
