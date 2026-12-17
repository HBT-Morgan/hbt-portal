import { useQuery } from "@tanstack/react-query";
import { CalendarDays, MapPin, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ItemCard } from "@/components/portal/LockedCard";
import { Button } from "@/components/ui/button";

export const EVENT_COLS = "id, org_id, title, kind, format, description, schedule_text, next_starts_at, location, position, published, created_at";
export const KIND_LABEL: Record<string, string> = { support_group: "Support group", workshop: "Workshop", intensive: "Intensive" };

/** Events + join links. Join links come from a server-checked function, so they only exist when entitled. */
export function useEvents(orgId: string) {
  return useQuery({
    queryKey: ["events", orgId],
    queryFn: async () => {
      const [ev, urls] = await Promise.all([
        supabase.from("program_events").select(EVENT_COLS).eq("org_id", orgId).eq("published", true).order("position"),
        supabase.rpc("event_join_urls"),
      ]);
      const join = new Map((urls.data ?? []).map((u) => [u.event_id, u.join_url]));
      return (ev.data ?? []).map((e) => ({ ...e, join_url: join.get(e.id) ?? null }));
    },
  });
}

type Ev = ReturnType<typeof useEvents>["data"] extends (infer T)[] | undefined ? T : never;

export function EventCard({ e, unlocked, priceText, purchaseUrl }: { e: Ev; unlocked: boolean; priceText?: string | null | undefined; purchaseUrl?: string | null | undefined }) {
  return (
    <ItemCard
      eyebrow={[KIND_LABEL[e.kind], e.format].filter(Boolean).join(" · ")}
      title={e.title}
      description={e.description}
      locked={!unlocked}
      priceText={priceText}
      purchaseUrl={purchaseUrl}
      action={
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2 text-muted-foreground">
            <CalendarDays className="h-4 w-4 shrink-0" />
            {e.next_starts_at ? new Date(e.next_starts_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : e.schedule_text || "Schedule coming soon"}
          </p>
          {e.next_starts_at && e.schedule_text && <p className="text-muted-foreground">{e.schedule_text}</p>}
          {e.location && <p className="flex items-center gap-2 text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{e.location}</p>}
          {e.join_url ? (
            <Button asChild className="w-full"><a href={e.join_url} target="_blank" rel="noopener noreferrer"><Users className="h-4 w-4" /> Join</a></Button>
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">You're in. The join link will appear here before it starts.</p>
          )}
        </div>
      }
    />
  );
}

export function TestBadge() {
  return <span className="inline-flex shrink-0 items-center rounded-full bg-cta px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-on-dark">Test</span>;
}
