import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { Streamdown } from "streamdown";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getMyWebsiteConversations, deleteMyWebsiteConversation } from "@/lib/guide/guide.functions";

/** Website transcripts stay separate from private chats and cannot be continued in the member portal. */
export function WebsiteThreads({ userId }: { userId: string }) {
  const query = useServerFn(getMyWebsiteConversations);
  const remove = useServerFn(deleteMyWebsiteConversation);
  const qc = useQueryClient();
  const [opened, setOpened] = useState<string | null>(null);
  const { data: sessions } = useQuery({ queryKey: ["website-conversations", userId], queryFn: () => query() });
  if (!sessions?.length) return null;
  async function deleteThread(sessionId: string) {
    if (!confirm("Delete this website conversation? This cannot be undone.")) return;
    try { await remove({ data: { sessionId } }); await qc.invalidateQueries({ queryKey: ["website-conversations", userId] }); }
    catch { toast.error("Could not delete this conversation. Please try again."); }
  }
  return <div className="mt-4 space-y-3">{sessions.map((s) => <div key={s.id} className="rounded-xl border bg-card">
    <div className="flex items-center gap-2 p-3"><Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left" onClick={() => setOpened(opened === s.id ? null : s.id)} aria-expanded={opened === s.id}>From the website · {new Date(s.created_at).toLocaleDateString()}</Button><Button size="icon" variant="ghost" className="shrink-0 text-destructive" aria-label="Delete website conversation" onClick={() => void deleteThread(s.id)}><Trash2 /></Button></div>
    {opened === s.id && <div className="max-h-96 space-y-4 overflow-y-auto border-t p-4"><p className="text-xs text-muted-foreground">Read-only website transcript</p>{s.messages.map((m, i) => <div key={i} className="text-sm"><p className="mb-1 font-semibold">{m.role === "user" ? "You" : "Healing Guide"}</p><Streamdown>{m.content}</Streamdown></div>)}</div>}
  </div>)}</div>;
}