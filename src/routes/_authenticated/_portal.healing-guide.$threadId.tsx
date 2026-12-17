import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { MendChat } from "@/components/mend/MendChat";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/_portal/healing-guide/$threadId")({
  head: () => ({ meta: [{ title: "Conversation with Healing Guide | Healing Broken Trust Portal" }, { name: "description", content: "Your private conversation with Healing Guide." }, { property: "og:title", content: "Conversation with Healing Guide" }, { property: "og:description", content: "Your private HBT guide." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: MendThread,
});

function MendThread() {
  const { threadId } = Route.useParams();
  const { org, userId } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["mend-thread", threadId], queryFn: async () => { const [thread, messages, settings] = await Promise.all([supabase.from("mend_threads").select("id, title").eq("id", threadId).eq("user_id", userId).single(), supabase.from("mend_messages").select("id, role, content, sources, created_at").eq("thread_id", threadId).eq("user_id", userId).order("created_at"), supabase.from("mend_settings").select("display_name").eq("org_id", org.id).single()]); if (thread.error) throw thread.error; return { thread: thread.data, messages: messages.data ?? [], name: settings.data?.display_name ?? "Healing Guide" }; } });
  async function rename() { const title = prompt("Conversation name", data?.thread.title ?? ""); if (!title?.trim()) return; await supabase.from("mend_threads").update({ title: title.trim(), updated_at: new Date().toISOString() }).eq("id", threadId).eq("user_id", userId); qc.invalidateQueries({ queryKey: ["mend-thread", threadId] }); }
  async function remove() { if (!confirm("Delete this conversation?")) return; await supabase.from("mend_threads").delete().eq("id", threadId).eq("user_id", userId); navigate({ to: "/healing-guide" }); }
  if (isLoading || !data) return <main className="mx-auto max-w-6xl px-4 py-8 text-muted-foreground">Loading conversation…</main>;
  return <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6"><div className="mb-4 flex items-center justify-between gap-3"><Button variant="ghost" onClick={() => navigate({ to: "/healing-guide" })}><ArrowLeft /> Conversations</Button><div className="flex gap-1"><Button size="icon" variant="ghost" onClick={rename} aria-label="Rename conversation"><Pencil /></Button><Button size="icon" variant="ghost" className="text-destructive" onClick={remove} aria-label="Delete conversation"><Trash2 /></Button></div></div><MendChat threadId={threadId} initial={data.messages} name={data.name} onFinished={() => qc.invalidateQueries({ queryKey: ["mend-thread", threadId] })} /></main>;
}