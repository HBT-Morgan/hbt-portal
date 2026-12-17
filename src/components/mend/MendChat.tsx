import { DocumentSources, type GuideCitation } from "./DocumentSources";
import { useMemo, useState } from "react";
import { MEND_IDENTIFIER_CAUTION, MEND_MASKING_NOTE } from "@/lib/mend/safety";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { recordMendConsent } from "@/lib/mend/mend.functions";
import { useOrg } from "@/lib/portal";
import { BookCallDialog } from "@/components/portal/BookCallDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { MendMark, useMendIcon } from "./MendMark";
import { supabase } from "@/integrations/supabase/client";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageActions, MessageAction, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputBody, PromptInputFooter, PromptInputSubmit, PromptInputTextarea, PromptInputTools } from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";

export type StoredMessage = { id: string; role: string; content: string; sources: unknown; created_at: string };

export function MendChat({ threadId, initial, name, onFinished, compact = false, previewAs = null }: { threadId: string; initial: StoredMessage[]; name: string; onFinished: () => void; compact?: boolean; previewAs?: string | null }) {
  const storedSources = useMemo(() => new Map(initial.map((message) => [message.id, Array.isArray(message.sources) ? message.sources as GuideCitation[] : []])), [initial]);
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/mend/chat",
    body: { threadId, previewAs },
    headers: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
    },
  }), [threadId, previewAs]);
  const initialMessages = useMemo<UIMessage[]>(() => initial.map((message) => ({ id: message.id, role: message.role as "user" | "assistant", parts: [{ type: "text", text: message.content }] })), [initial]);
  const { messages, sendMessage, status, stop, error } = useChat({ id: threadId, transport, messages: initialMessages, onFinish: onFinished });
  const [draft, setDraft] = useState("");
  const [call, setCall] = useState(false);
  const [notice, setNotice] = useState(false);
  const privacy = useMendPrivacy();
  const icon = useMendIcon().data;
  const starters = ["Why do our conversations keep spiraling?", "What helps rebuild safety after betrayal?", "How can I prepare for the workshop?"];
  if (privacy.data && !privacy.data.consented) return <ConsentGate text={privacy.data.notice} name={name} onAccepted={() => privacy.refetch()} />;
  return (
    <div className={`flex min-h-0 flex-1 flex-col overflow-hidden bg-card ${compact ? "" : "min-h-[calc(100vh-13rem)] rounded-xl border"}`}>
      <Conversation className="min-h-0"><ConversationContent className="mx-auto w-full max-w-3xl">
        {!messages.length && <ConversationEmptyState icon={<MendMark customUrl={icon} className="h-9 w-9" />} title={`Ask ${name}`} description="Choose a starting point or ask in your own words."><div className="mt-4 flex flex-wrap justify-center gap-2">{starters.map((starter) => <Button key={starter} variant="outline" size="sm" onClick={() => sendMessage({ text: starter })}>{starter}</Button>)}</div></ConversationEmptyState>}
        {messages.map((message) => <Message key={message.id} from={message.role}>{message.role === "assistant" && <MendMark customUrl={icon} className="mt-1 h-6 w-6 shrink-0" />}<MessageContent>{message.parts.map((part, index) => part.type === "text" ? <MessageResponse key={index}>{part.text}</MessageResponse> : null)}{message.role === "assistant" && <DocumentSources sources={[...(storedSources.get(message.id) ?? []), ...message.parts.flatMap(part => part.type === "data-sources" && "data" in part && Array.isArray(part.data) ? part.data as GuideCitation[] : [])]} />}{(storedSources.get(message.id) ?? []).filter(s => !s.openable).map(source => source.url && !source.locked ? <a key={source.sourceId} href={source.url} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-primary underline">{source.title}</a> : <p key={source.sourceId} className="mt-1 text-xs text-muted-foreground">{source.title}{source.locked ? " · MasterClass access required" : ""}</p>)}</MessageContent>{message.role === "assistant" && <MessageActions><MessageAction label="Helpful" tooltip="Helpful" onClick={() => vote(message.id, 1)}><ThumbsUp /></MessageAction><MessageAction label="Not helpful" tooltip="Not helpful" onClick={() => vote(message.id, -1)}><ThumbsDown /></MessageAction></MessageActions>}</Message>)}
        {status === "submitted" && <Shimmer>{`${name} is finding the right HBT material…`}</Shimmer>}
        {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error.message}</p>}
      </ConversationContent><ConversationScrollButton /></Conversation>
      <div className="border-t p-3 sm:p-4"><PromptInput onSubmit={({ text }) => { const clean = text.trim(); if (!clean) return; setDraft(""); return sendMessage({ text: clean }); }}><PromptInputBody><PromptInputTextarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Ask ${name}… (no medical or identifying details, please)`} /></PromptInputBody><PromptInputFooter><PromptInputTools><span className="px-2 text-xs text-muted-foreground">{MEND_IDENTIFIER_CAUTION}</span></PromptInputTools><PromptInputSubmit status={status} onStop={stop} disabled={!draft.trim() && status === "ready"} /></PromptInputFooter></PromptInput></div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t px-4 py-2 text-center text-xs text-muted-foreground"><span>{name} is an AI guide, not a therapist. Your chats are private to you.</span><button type="button" className="inline-flex items-center gap-1 underline" onClick={() => setNotice(true)}><ShieldCheck className="h-3 w-3" />Privacy notice</button><button type="button" className="inline-flex items-center gap-1 font-semibold text-primary underline" onClick={() => setCall(true)}><PhoneCall className="h-3 w-3" />Talk to our team</button></div>
      <BookCallDialog open={call} onOpenChange={setCall} />
      <Dialog open={notice} onOpenChange={setNotice}><DialogContent><DialogHeader><DialogTitle>Privacy notice</DialogTitle></DialogHeader><p className="whitespace-pre-line text-sm text-muted-foreground">{privacy.data?.notice}</p></DialogContent></Dialog>
    </div>
  );
}

async function vote(messageId: string, value: 1 | -1) {
  const { data: message } = await supabase.from("mend_messages").select("org_id, user_id").eq("id", messageId).maybeSingle();
  if (!message) return;
  await supabase.from("mend_feedback").upsert({ message_id: messageId, org_id: message.org_id, user_id: message.user_id, value, updated_at: new Date().toISOString() });
}
function useMendPrivacy() {
  const { org, userId } = useOrg();
  return useQuery({
    queryKey: ["mend-privacy", org.id, userId],
    queryFn: async () => {
      const [{ data: s }, { data: ok }] = await Promise.all([
        supabase.from("mend_settings").select("privacy_notice, privacy_version").eq("org_id", org.id).maybeSingle(),
        supabase.rpc("mend_has_consent", { _uid: userId, _org: org.id }),
      ]);
      return { notice: s?.privacy_notice ?? "", version: s?.privacy_version ?? 1, consented: !!ok };
    },
  });
}

function ConsentGate({ text, name, onAccepted }: { text: string; name: string; onAccepted: () => void }) {
  const accept = useServerFn(recordMendConsent);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-xl rounded-2xl border bg-card p-6 sm:p-8">
      <ShieldCheck className="h-8 w-8 text-primary" />
      <h2 className="mt-3 font-display text-2xl">Before you use {name}</h2>
      <p className="mt-3 rounded-lg bg-row-active p-3 text-sm font-semibold">{MEND_IDENTIFIER_CAUTION}</p>
      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{text}</p>
      <p className="mt-3 text-xs text-muted-foreground">{MEND_MASKING_NOTE} Conversations are deleted automatically after the retention period set by HBT.</p>
      <Button className="mt-6 w-full" disabled={busy} onClick={async () => { setBusy(true); try { await accept(); qc.invalidateQueries({ queryKey: ["mend-privacy"] }); onAccepted(); } finally { setBusy(false); } }}>I understand, continue</Button>
    </div>
  );
}
