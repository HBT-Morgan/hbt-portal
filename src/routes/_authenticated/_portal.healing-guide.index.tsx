import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, MessageSquarePlus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { Button } from "@/components/ui/button";
import { getMendMemberConfig } from "@/lib/mend/mend.functions";
import { WebsiteThreads } from "@/components/mend/WebsiteThreads";
import { MendMark, useMendIcon } from "@/components/mend/MendMark";

export const Route = createFileRoute("/_authenticated/_portal/healing-guide/")({
  head: () => ({ meta: [
    { title: "Healing Guide | Healing Broken Trust Portal" },
    { name: "description", content: "A private AI guide grounded in Healing Broken Trust teaching." },
    { property: "og:title", content: "Healing Guide | Healing Broken Trust Portal" },
    { property: "og:description", content: "A private AI guide grounded in Healing Broken Trust teaching." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: MendHome,
});

function MendHome() {
  const { org, userId } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const icon = useMendIcon().data;
  const { data, isLoading } = useQuery({ queryKey: ["mend-home", org.id, userId], queryFn: async () => {
    const [settings, access, sources, threads] = await Promise.all([
      supabase.from("mend_settings").select("display_name, tagline, access_mode, daily_message_limit").eq("org_id", org.id).single(),
      supabase.rpc("mend_has_access", { _uid: userId, _org: org.id }),
      getMendMemberConfig().catch(() => ({ ready: false })),
      supabase.from("mend_threads").select("id, title, updated_at").eq("org_id", org.id).eq("user_id", userId).order("updated_at", { ascending: false }),
    ]);
    return { settings: settings.data, allowed: !!access.data, sourceCount: sources.ready ? 1 : 0, threads: threads.data ?? [] };
  }});
  async function createThread() { const { data: thread, error } = await supabase.from("mend_threads").insert({ org_id: org.id, user_id: userId }).select("id").single(); if (!error && thread) navigate({ to: "/healing-guide/$threadId", params: { threadId: thread.id } }); }
  async function clearAll() { if (!confirm("Delete all your Healing Guide conversations? This cannot be undone.")) return; await supabase.from("mend_threads").delete().eq("user_id", userId).eq("org_id", org.id); qc.invalidateQueries({ queryKey: ["mend-home"] }); }
  if (isLoading) return <main className="mx-auto max-w-5xl px-4 py-12 text-muted-foreground">Loading Healing Guide…</main>;
  return <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Your private guide</p><h1 className="mt-1 font-display text-5xl">{data?.settings?.display_name ?? "Healing Guide"}</h1><p className="mt-2 max-w-2xl text-muted-foreground">{data?.settings?.tagline}</p></div>{data?.allowed && data.sourceCount > 0 && <Button onClick={createThread}><MessageSquarePlus /> New conversation</Button>}</div>
    {!data?.allowed ? <div className="mt-10 rounded-xl border bg-card p-8 text-center"><Lock className="mx-auto h-8 w-8 text-primary" /><h2 className="mt-4 font-display text-2xl">Healing Guide is unavailable</h2><p className="mt-2 text-sm text-muted-foreground">Please contact the HBT team for help.</p></div> : data.sourceCount === 0 ? <div className="mt-10 rounded-xl border bg-card p-8 text-center"><MendMark customUrl={icon} className="mx-auto h-10 w-10" /><h2 className="mt-4 font-display text-2xl">Healing Guide is still being set up</h2><p className="mt-2 text-sm text-muted-foreground">The HBT team is adding trusted teaching materials. Check back soon.</p></div> : <><div className="mt-10 grid gap-3">{data.threads.length ? data.threads.map((thread) => <Link key={thread.id} to="/healing-guide/$threadId" params={{ threadId: thread.id }} className="rounded-xl border bg-card p-5 transition hover:border-primary"><p className="font-semibold">{thread.title}</p><p className="mt-1 text-xs text-muted-foreground">Updated {new Date(thread.updated_at).toLocaleDateString()}</p></Link>) : <button onClick={createThread} className="rounded-xl border border-dashed p-10 text-center text-muted-foreground hover:border-primary hover:text-foreground">Start your first private conversation</button>}</div>{data.threads.length > 0 && <Button variant="ghost" className="mt-6 text-destructive" onClick={clearAll}><Trash2 /> Delete all my Healing Guide history</Button>}</>}
    <WebsiteThreads userId={userId} />
    <p className="mt-10 text-center text-xs text-muted-foreground">Healing Guide is an AI guide, not a therapist.</p></main>;
}