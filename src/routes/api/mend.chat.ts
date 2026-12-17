import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { createOpenAI } from "@ai-sdk/openai";
import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, type UIMessage } from "ai";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { HBT_ORG_SLUG } from "@/lib/hbt";
import { maskIdentifiers, classifyMendSafety, mendSafetyResponse, MEND_EMPTY_RESPONSE, MEND_NO_MATCH_RESPONSE } from "@/lib/mend/safety";
import { GUIDE_OUTAGE_MESSAGE, recordGuideFailure, recordGuideOk } from "@/lib/guide/health.server";
import { createLovableAiGatewayRunIdFetch, embedTexts, LOVABLE_AI_BASE_URL } from "@/lib/mend/gateway.server";

const bodySchema = z.object({ threadId: z.string().uuid(), messages: z.array(z.any()).min(1).max(120), previewAs: z.string().max(80).regex(/^(public|member|product:[a-z0-9-]+)$/).nullable().optional() });

export const Route = createFileRoute("/api/mend/chat")({
  server: { handlers: { POST: async ({ request }) => {
    try { return await answer(request); } catch (e) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).maybeSingle();
      if (org) await recordGuideFailure(supabaseAdmin, org.id, "portal", e);
      return new Response(GUIDE_OUTAGE_MESSAGE, { status: 503 });
    }
  } } },
});

async function answer(request: Request): Promise<Response> {
    const auth = request.headers.get("authorization");
    if (!auth?.startsWith("Bearer ")) return new Response("Unauthorized", { status: 401 });
    const token = auth.slice(7);
    const url = process.env['SUPABASE_URL'];
    const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
    if (!url || !key) return new Response("Portal unavailable", { status: 503 });
    const userClient = createClient<Database>(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: claims, error: authError } = await userClient.auth.getClaims(token);
    const userId = claims?.claims?.sub;
    if (authError || !userId) return new Response("Unauthorized", { status: 401 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return new Response("Invalid request", { status: 400 });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: org } = await supabaseAdmin.from("organizations").select("id, support_email").eq("slug", HBT_ORG_SLUG).single();
    if (!org) return new Response("Portal unavailable", { status: 503 });
    const [{ data: allowed }, { data: isAdmin }, { data: consented }, { data: thread }, { data: settings }] = await Promise.all([
      userClient.rpc("mend_has_access", { _uid: userId, _org: org.id }),
      userClient.rpc("is_org_admin", { _uid: userId, _org: org.id }),
      userClient.rpc("mend_has_consent", { _uid: userId, _org: org.id }),
      userClient.from("mend_threads").select("id").eq("id", parsed.data.threadId).eq("user_id", userId).maybeSingle(),
      supabaseAdmin.from("mend_settings").select("display_name, tagline").eq("org_id", org.id).single(),
    ]);
    if (!allowed) return new Response("Healing Guide isn't available on your account", { status: 403 });
    if (!consented) return new Response("Please review and accept the Healing Guide privacy notice first", { status: 403 });
    if (!thread) return new Response("Conversation not found", { status: 404 });
    const rawMessages = parsed.data.messages as UIMessage[];
    const rawLast = rawMessages.at(-1);
    const rawPrompt = rawLast?.parts?.filter((part) => part.type === "text").map((part) => part.text).join(" ").trim() ?? "";
    // Mask obvious identifiers before anything is stored or sent to the AI service.
    const messages = rawMessages.map((m) => ({ ...m, parts: (m.parts ?? []).map((part) => (part.type === "text" ? { ...part, text: maskIdentifiers(part.text) } : part)) })) as UIMessage[];
    const last = messages.at(-1);
    const prompt = maskIdentifiers(rawPrompt);
    if (!prompt) return new Response("A message is required", { status: 400 });
    const { error: limitError } = await userClient.rpc("mend_consume_daily_message", { _org: org.id });
    if (limitError) return new Response(limitError.message, { status: 429 });
    const ip = (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0]?.trim() ?? "unknown";
    const { data: underRate } = await supabaseAdmin.rpc("hit_rate_limit", { _key: `mend:${userId}:${ip}`, _limit: 12, _window_seconds: 60 });
    if (!underRate) return new Response("Please wait a moment before sending another message", { status: 429 });

    await supabaseAdmin.from("mend_messages").upsert({ org_id: org.id, thread_id: thread.id, user_id: userId, sdk_message_id: last?.id ?? crypto.randomUUID(), role: "user", content: prompt }, { onConflict: "thread_id,sdk_message_id" });
    await supabaseAdmin.from("mend_threads").update(messages.length <= 1 ? { updated_at: new Date().toISOString(), title: prompt.slice(0, 60) } : { updated_at: new Date().toISOString() }).eq("id", thread.id);
    const safety = classifyMendSafety(rawPrompt);
    if (safety) {
      await supabaseAdmin.from("mend_safety_events").insert({ org_id: org.id, category: safety });
      return fixedAnswer(mendSafetyResponse(safety, org.support_email), async (text) => {
        await supabaseAdmin.from("mend_messages").insert({ org_id: org.id, thread_id: thread.id, user_id: userId, role: "assistant", content: text, safety_category: safety });
      });
    }

    try { const { rebuildProgramsSource } = await import("@/lib/mend/programs.server"); await rebuildProgramsSource(supabaseAdmin, org.id); } catch (e) { console.error("programs source refresh failed", e instanceof Error ? e.message : e); }
    const { count: sourceCount } = await supabaseAdmin.from("mend_sources").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "indexed");
    if (!sourceCount) return fixedAnswer(MEND_EMPTY_RESPONSE, (text) => saveAssistant(supabaseAdmin, org.id, thread.id, userId, text, []));
    const [vector] = await embedTexts([prompt]);
    if (!vector) throw new Error("Embedding service returned no vector");
    const { resolveScope, matchScoped, findNudge } = await import("@/lib/mend/tiers.server");
    const scope = await resolveScope(supabaseAdmin, org.id, userId, !!isAdmin, parsed.data.previewAs);
    const { data: matches, error: matchError } = await matchScoped(supabaseAdmin, org.id, vector, scope);
    if (matchError) throw new Error(`Knowledge search failed: ${matchError.message}`);
    const nudge = await findNudge(supabaseAdmin, org.id, vector, scope);
    const nudgeLine = nudge ? `\n\n_${nudge.text}_` : "";
    if (nudge) await supabaseAdmin.rpc("mend_count_nudge", { _org: org.id });
    const relevant = ((matches ?? []) as { source_id: string; content: string; similarity: number }[]).filter((row) => row.similarity >= 0.28);
    if (!relevant.length) return fixedAnswer(MEND_NO_MATCH_RESPONSE + nudgeLine, (text) => saveAssistant(supabaseAdmin, org.id, thread.id, userId, text, []));
    const sourceIds = [...new Set(relevant.map((row) => row.source_id))];
    const { data: sourceRows } = await supabaseAdmin.from("mend_sources").select("id, title, source_type, source_url, podcast_episode_id, lesson_id, display_title, file_path, file_mime, members_can_open").in("id", sourceIds).eq("org_id", org.id);
    const sourceMap = new Map((sourceRows ?? []).map((row) => [row.id, row]));
    // Every source here already passed the tier filter for this caller, so its file chip may be offered.
    const citations = (sourceRows ?? []).map((source) => ({ sourceId: source.id, title: source.display_title || source.title.replace(/\.[^.]+$/, ""), openable: source.source_type === "file" && !!source.file_path && source.members_can_open, mime: source.file_mime, type: source.source_type, url: source.source_url, locked: false }));
    const excerpts: string[] = [];
    for (const row of relevant) {
      const source = sourceMap.get(row.source_id);
      if (source) excerpts.push(`[Source: ${source.title}]\n${row.content}`);
    }
    if (!excerpts.length) return fixedAnswer(MEND_NO_MATCH_RESPONSE + nudgeLine, (text) => saveAssistant(supabaseAdmin, org.id, thread.id, userId, text, citations));

    const { data: profile } = await supabaseAdmin.from("profiles").select("first_name").eq("id", userId).maybeSingle();
    const { data: entitlements } = await supabaseAdmin.from("member_entitlements").select("products(name, slug)").eq("org_id", org.id).eq("user_id", userId).eq("status", "active");
    const programNames = (entitlements ?? []).map((row) => (row.products as { name?: string } | null)?.name).filter(Boolean).join(", ");
    const run = createLovableAiGatewayRunIdFetch(request.headers.get("X-Lovable-AIG-Run-ID") ?? undefined);
    const aiKey = process.env['LOVABLE_API_KEY'];
    if (!aiKey) throw new Error("LOVABLE_API_KEY is not configured");
    const provider = createOpenAI({ name: "lovable", apiKey: aiKey, baseURL: LOVABLE_AI_BASE_URL, headers: { "Lovable-API-Key": aiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" }, fetch: run.fetch });
    const history = messages.slice(-20);
    const result = streamText({
      model: provider.responses("openai/gpt-6-astra"),
      system: `You are ${settings?.display_name ?? "Healing Guide"}, ${settings?.tagline ?? "an HBT guide"}. You answer ONLY from the HBT excerpts below. Never use general knowledge or fill gaps. If the excerpts do not answer the question, say you do not have HBT material on it and suggest they talk to the HBT team using the \"Talk to our team\" button, or a 1-on-1 session. Be warm, steady, plain, neutral, and concise. This is educational guidance, not therapy, diagnosis, legal advice, or medical advice. Never take sides or assign blame. Never ask for partner names or identifying details. Encourage the HBT process, groups, workshop, or sessions only when relevant. Cite source titles naturally. For an openable file you may say "I’ve linked the guide below" and keep excerpts brief rather than reproducing long passages. Member: ${profile?.first_name ?? "member"}. Program: ${programNames || "not specified"}.\n\nHBT EXCERPTS:\n${excerpts.join("\n\n")}`,
      messages: await convertToModelMessages(history),
      providerOptions: { openai: { forceReasoning: true, reasoningEffort: "medium", reasoningSummary: "auto", store: false, include: ["reasoning.encrypted_content"] } },
      maxRetries: 2,
      abortSignal: request.signal,
      onError: async ({ error }) => { await recordGuideFailure(supabaseAdmin, org.id, "portal", error); },
      onFinish: async ({ text }) => { await saveAssistant(supabaseAdmin, org.id, thread.id, userId, text + nudgeLine, citations); await recordGuideOk(supabaseAdmin, org.id); },
    });
    const { data: prior } = await supabaseAdmin.from("ghl_outbox").select("id").eq("org_id", org.id).eq("user_id", userId).eq("event", "mend_first_used").limit(1);
    if (!prior?.length) await supabaseAdmin.rpc("enqueue_ghl_event", { _org: org.id, _user: userId, _event: "mend_first_used", _payload: {}, _dedupe: `mend-first:${userId}` });
    const stream = createUIMessageStream({ execute: async ({ writer }) => {
      writer.write({ type: "data-sources", data: citations });
      if (!nudgeLine) { writer.merge(result.toUIMessageStream({ sendReasoning: true, onError: () => GUIDE_OUTAGE_MESSAGE })); return; }
      for await (const chunk of result.toUIMessageStream({ sendReasoning: true, sendFinish: false, onError: () => GUIDE_OUTAGE_MESSAGE })) writer.write(chunk);
      const nid = crypto.randomUUID();
      writer.write({ type: "text-start", id: nid }); writer.write({ type: "text-delta", id: nid, delta: nudgeLine }); writer.write({ type: "text-end", id: nid });
      writer.write({ type: "finish" });
    } });
    const response = createUIMessageStreamResponse({ stream, ...(run.getRunId() ? { headers: { "X-Lovable-AIG-Run-ID": run.getRunId() as string } } : {}) });
    return response;
}

async function saveAssistant(admin: any, orgId: string, threadId: string, userId: string, text: string, sources: unknown[]) {
  await admin.from("mend_messages").insert({ org_id: orgId, thread_id: threadId, user_id: userId, role: "assistant", content: text, sources });
}

function fixedAnswer(text: string, save: (text: string) => Promise<void>) {
  const id = crypto.randomUUID();
  const stream = createUIMessageStream({ execute: async ({ writer }) => { writer.write({ type: "text-start", id }); writer.write({ type: "text-delta", id, delta: text }); writer.write({ type: "text-end", id }); await save(text); } });
  return createUIMessageStreamResponse({ stream });
}