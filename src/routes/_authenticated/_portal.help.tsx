import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Clock, Mail, Phone, PhoneCall } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { BookCallDialog } from "@/components/portal/BookCallDialog";
import { MendMark, useMendIcon } from "@/components/mend/MendMark";

export const Route = createFileRoute("/_authenticated/_portal/help")({
  head: () => ({
    meta: [
      { title: "Get Help | Healing Broken Trust Portal" },
      { name: "description", content: "How to reach the Healing Broken Trust team." },
      { property: "og:title", content: "Get Help | Healing Broken Trust Portal" },
      { property: "og:description", content: "How to reach the Healing Broken Trust team." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HelpPage,
});

export function useSupportContact(orgId: string) {
  return useQuery({
    queryKey: ["support-contact", orgId],
    queryFn: async () => (await supabase.from("support_contact").select("email, phone, hours, help_text, discovery_url, discovery_label").eq("org_id", orgId).maybeSingle()).data,
  });
}

function HelpPage() {
  const { org } = useOrg();
  const { data: c } = useSupportContact(org.id);
  const [call, setCall] = useState(false);
  const mendIcon = useMendIcon().data;
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold sm:text-4xl">Get Help</h1>
      <p className="mt-2 text-muted-foreground">{c?.help_text || "We're here to help with your program, sessions or the portal."}</p>
      <div className="mt-6 space-y-3">
        <div className="rounded-2xl border bg-card p-5">
          <p className="flex items-center gap-2 font-semibold"><PhoneCall className="h-4 w-4 text-primary" /> {c?.discovery_label ?? "Book a call with our team"}</p>
          <p className="mt-1 text-sm text-muted-foreground">Pick a time that suits you for a free call.</p>
          <Button className="mt-3" onClick={() => setCall(true)}>{c?.discovery_label ?? "Book a call with our team"}</Button>
        </div>
        <div className="rounded-2xl border bg-card p-5">
          <p className="flex items-center gap-2 font-semibold"><MendMark customUrl={mendIcon} className="h-5 w-5" /> Ask Healing Guide</p>
          <p className="mt-1 text-sm text-muted-foreground">Quick answers about HBT programs, workshops, sessions and this portal.</p>
          <Button variant="outline" className="mt-3" onClick={() => window.dispatchEvent(new Event("hbt:open-mend"))}>Open Healing Guide</Button>
        </div>
        {(c?.email || c?.phone || c?.hours) && (
          <div className="space-y-2 rounded-2xl border bg-card p-5 text-sm">
            {c.email && <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-primary" /><a className="text-primary underline" href={`mailto:${c.email}`}>{c.email}</a></p>}
            {c.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-primary" /><a className="text-primary underline" href={`tel:${c.phone}`}>{c.phone}</a></p>}
            {c.hours && <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-primary" />{c.hours}</p>}
          </div>
        )}
        <p className="rounded-2xl bg-row-active p-4 text-sm">If you are in crisis, call or text <strong>988</strong>. If you are in immediate danger, call <strong>911</strong>.</p>
      </div>
      <BookCallDialog open={call} onOpenChange={setCall} url={c?.discovery_url} />
    </main>
  );
}
