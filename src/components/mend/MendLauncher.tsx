import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Expand, MessageSquarePlus, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { useIsMobile } from "@/hooks/use-mobile";
import { MendChat, type StoredMessage } from "./MendChat";
import { MendMark, useMendIcon } from "./MendMark";
import { WebsiteThreads } from "./WebsiteThreads";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

type Thread = { id: string; title: string; updated_at: string };

export function MendLauncher() {
  const { org, userId } = useOrg();
  const mobile = useIsMobile();
  const qc = useQueryClient();
  const icon = useMendIcon().data;
  const [open, setOpen] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [tip, setTip] = useState(false);
  useEffect(() => { setTip(localStorage.getItem("hbt-mend-tip-seen") !== "1"); }, []);
  useEffect(() => { const show = () => { setOpen(true); localStorage.setItem("hbt-mend-tip-seen", "1"); setTip(false); }; window.addEventListener("hbt:open-mend", show); return () => window.removeEventListener("hbt:open-mend", show); }, []);
  const home = useQuery({
    queryKey: ["mend-launcher", org.id, userId],
    enabled: open,
    queryFn: async () => {
      const [settings, access, threads] = await Promise.all([
        supabase.from("mend_settings").select("display_name").eq("org_id", org.id).single(),
        supabase.rpc("mend_has_access", { _uid: userId, _org: org.id }),
        supabase.from("mend_threads").select("id,title,updated_at").eq("org_id", org.id).eq("user_id", userId).order("updated_at", { ascending: false }),
      ]);
      return { name: settings.data?.display_name ?? "Healing Guide", allowed: !!access.data, threads: (threads.data ?? []) as Thread[] };
    },
  });
  const chat = useQuery({
    queryKey: ["mend-launcher-thread", threadId],
    enabled: !!threadId,
    queryFn: async () => (await supabase.from("mend_messages").select("id,role,content,sources,created_at").eq("thread_id", threadId ?? "").eq("user_id", userId).order("created_at")).data as StoredMessage[] ?? [],
  });
  async function createThread() {
    const { data } = await supabase.from("mend_threads").insert({ org_id: org.id, user_id: userId }).select("id").single();
    if (data) { setThreadId(data.id); void qc.invalidateQueries({ queryKey: ["mend-launcher"] }); }
  }
  async function removeThread(id: string) {
    await supabase.from("mend_threads").delete().eq("id", id).eq("user_id", userId);
    if (threadId === id) setThreadId(null);
    void qc.invalidateQueries({ queryKey: ["mend-launcher"] });
  }
  const body = (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <MendMark customUrl={icon} className="h-7 w-7" />
        <p className="font-display text-xl">{home.data?.name ?? "Healing Guide"}</p>
        {threadId && <Button size="sm" variant="ghost" onClick={() => setThreadId(null)}>Chats</Button>}
        <Button asChild size="icon" variant="ghost" className="ml-auto" aria-label="Open full-page Healing Guide">{threadId ? <Link to="/healing-guide/$threadId" params={{ threadId }}><Expand /></Link> : <Link to="/healing-guide"><Expand /></Link>}</Button>
        <Button size="icon" variant="ghost" onClick={() => setOpen(false)} aria-label="Close Healing Guide"><X /></Button>
      </div>
      {!home.data?.allowed ? <p className="m-auto px-8 text-center text-sm text-muted-foreground">Healing Guide is not available for this account.</p> : threadId && chat.data ? (
        <MendChat compact threadId={threadId} initial={chat.data} name={home.data.name} onFinished={() => void qc.invalidateQueries({ queryKey: ["mend-launcher-thread", threadId] })} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <Button className="w-full" onClick={createThread}><MessageSquarePlus /> New conversation</Button>
          <div className="mt-4 space-y-2">{home.data?.threads.map((thread) => <div key={thread.id} className="flex items-center rounded-lg border bg-card"><button className="min-w-0 flex-1 p-3 text-left" onClick={() => setThreadId(thread.id)}><p className="truncate text-sm font-semibold">{thread.title}</p><p className="text-xs text-muted-foreground">{new Date(thread.updated_at).toLocaleDateString()}</p></button><Button size="icon" variant="ghost" className="mr-1 text-destructive" onClick={() => void removeThread(thread.id)} aria-label="Delete conversation"><Trash2 /></Button></div>)}</div>
          <WebsiteThreads userId={userId} />
          {home.isLoading && <p className="mt-6 text-center text-sm text-muted-foreground">Loading Healing Guide…</p>}
        </div>
      )}
    </div>
  );
  function launch() { setOpen(true); if (tip) { localStorage.setItem("hbt-mend-tip-seen", "1"); setTip(false); } }
  return <>
    {tip && <div className="fixed bottom-40 right-4 z-40 flex items-center gap-2 rounded-md border bg-popover px-3 py-2 text-sm shadow-md md:bottom-24"><span>Ask Healing Guide</span><button aria-label="Dismiss Healing Guide tip" onClick={() => { localStorage.setItem("hbt-mend-tip-seen", "1"); setTip(false); }}><X className="h-4 w-4" /></button></div>}
    <button type="button" onClick={launch} aria-label="Open Healing Guide" className="fixed bottom-24 right-4 z-40 rounded-full ring-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:bottom-6 md:right-6"><MendMark variant="launcher" customUrl={icon} className="h-14 w-14 p-3" /></button>
    {mobile ? <Sheet open={open} onOpenChange={setOpen}><SheetContent side="bottom" className="h-[100dvh] p-0 [&>button.absolute]:hidden"><SheetHeader className="sr-only"><SheetTitle>Healing Guide</SheetTitle></SheetHeader>{body}</SheetContent></Sheet> : open && <div className="fixed bottom-24 right-6 z-50 h-[min(640px,calc(100vh-7rem))] w-[400px] overflow-hidden rounded-lg border bg-background shadow-xl">{body}</div>}
  </>;
}