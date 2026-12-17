import { createFileRoute } from "@tanstack/react-router";
import { createOpenAI } from "@ai-sdk/openai";
import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, type UIMessage } from "ai";
import { z } from "zod";
import { isSubstantiveQuestion, needsWidgetHandoff, publicSourceTitle, publicSourceUrl, sanitizeWidgetAnswer, widgetSystemPrompt, WIDGET_GREETING, WIDGET_HANDOFF } from "@/lib/guide/answer-policy";
import type { Json } from "@/integrations/supabase/types";
import { maskIdentifiers, classifyMendSafety, mendSafetyResponse } from "@/lib/mend/safety";
import { createLovableAiGatewayRunIdFetch, embedTexts, LOVABLE_AI_BASE_URL } from "@/lib/mend/gateway.server";
import { GUIDE_OUTAGE_MESSAGE, recordGuideFailure, recordGuideOk } from "@/lib/guide/health.server";
import { ipHash, jres, loadWidget, optionsResponse, requestIp, verifyWidgetCaller, widgetKey, corsHeaders } from "@/lib/guide/widget.server";

const bodySchema = z.object({ key: z.string().max(80), token: z.string().min(10).max(80), message: z.string().max(4000) });

function streamWithCors(response: Response, origin: string) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(origin))) headers.set(k, v);
  return new Response(response.body, { status: response.status, headers });
}

/** Anonymous Healing Guide chat for the public website widget. Free questions, then the lead gate. */
export const Route = createFileRoute("/api/public/guide/chat")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        return optionsResponse(settings ? verifyWidgetCaller(settings, request, widgetKey(request)) : null);
      },
      POST: async ({ request }) => {
        try { return await answer(request); } catch (e) {
          // Genuine outage: log the real reason (no chat content) and keep CORS so the widget can show it.
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const settings = await loadWidget(supabaseAdmin).catch(() => null);
          const origin = settings ? verifyWidgetCaller(settings, request, widgetKey(request)) : null;
          if (settings) await recordGuideFailure(supabaseAdmin, settings.orgId, "website", e);
          return jres({ error: "outage", message: GUIDE_OUTAGE_MESSAGE }, 503, origin);
        }
      },
    },
  },
});

async function answer(request: Request): Promise<Response> {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const settings = await loadWidget(supabaseAdmin);
        if (!settings) return jres({ error: "unavailable" }, 503);
        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return jres({ error: "invalid" }, 400);
        const origin = verifyWidgetCaller(settings, request, widgetKey(request, parsed.data.key));
        if (!origin) return jres({ error: "forbidden" }, 403);
        const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("id", settings.orgId).single();
        if (!org) return jres({ error: "unavailable" }, 503, origin);

        const { data: session } = await supabaseAdmin.from("guide_sessions").select("id, visitor_id, question_count").eq("org_id", settings.orgId).eq("token", parsed.data.token).maybeSingle();
        if (!session) return jres({ error: "session_not_found" }, 404, origin);

        const substantive = isSubstantiveQuestion(parsed.data.message);
        // Only substantive questions consume the anonymous allowance.
        if (substantive && !session.visitor_id && session.question_count >= settings.freeQuestions) {
          return jres({ gate: true }, 403, origin);
        }

        // Abuse and cost control: per-IP, per-session, per-visitor and a global daily cap.
        const hash = await ipHash(requestIp(request));
        const today = new Date().toISOString().slice(0, 10);
        const limits: [string, number, number][] = [
          [`guide-ip:${hash}`, 20, 60],
          [`guide-sess:${session.id}`, 8, 60],
          ...(substantive ? [[`guide-global:${today}`, settings.globalDailyCap, 86400] as [string, number, number]] : []),
        ];
        if (substantive && session.visitor_id) limits.push([`guide-vis:${session.visitor_id}:${today}`, settings.identifiedDailyLimit, 86400]);
        for (const [key, limit, window] of limits) {
          const { data: ok } = await supabaseAdmin.rpc("hit_rate_limit", { _key: key, _limit: limit, _window_seconds: window });
          if (!ok) return jres({ error: "rate_limited" }, 429, origin);
        }
        // One admin alert per day when the global widget cap reaches 80%.
        const { data: globalRow } = await supabaseAdmin.from("rate_limits").select("hits").eq("key", `guide-global:${today}`).maybeSingle();
        if ((globalRow?.hits ?? 0) >= Math.floor(settings.globalDailyCap * 0.8)) {
          const { data: first } = await supabaseAdmin.rpc("hit_rate_limit", { _key: `guide-alert:${today}`, _limit: 1, _window_seconds: 86400 });
          if (first) {
            const { audit } = await import("@/lib/security.server");
            await audit(supabaseAdmin, { actorId: null, action: "guide.widget_cap_alert", recordType: "guide_widget_settings", recordId: settings.orgId, meta: { hits: globalRow?.hits ?? 0, cap: settings.globalDailyCap } });
          }
        }

        const prompt = maskIdentifiers(parsed.data.message.trim());
        const saveAssistant = async (text: string, sources: NonNullable<Json>, handoff = false, safetyCategory: string | null = null) => {
          await supabaseAdmin.from("guide_messages").insert({ org_id: settings.orgId, session_id: session.id, role: "assistant", content: text, sources, handoff, safety_category: safetyCategory });
        };
        const fixed = (text: string, sources: NonNullable<Json> = [], handoff = false, safetyCategory: string | null = null) => {
          const id = crypto.randomUUID();
          const stream = createUIMessageStream({ execute: async ({ writer }) => {
            writer.write({ type: "text-start", id });
            writer.write({ type: "text-delta", id, delta: text });
            writer.write({ type: "text-end", id });
            writer.write({ type: "data-widget", data: { handoff, sources, counted: substantive } });
            await saveAssistant(text, sources, handoff, safetyCategory);
          } });
          return streamWithCors(createUIMessageStreamResponse({ stream }), origin);
        };
        if (!substantive) return fixed(WIDGET_GREETING);
        const { data: claimed, error: claimError } = await supabaseAdmin.rpc("guide_claim_question", { _session: session.id, _limit: settings.freeQuestions });
        if (claimError) return jres({ error: "unavailable" }, 503, origin);
        if (!claimed) return jres({ gate: true }, 403, origin);
        await supabaseAdmin.from("guide_messages").insert({ org_id: settings.orgId, session_id: session.id, role: "user", content: prompt });

        const safety = classifyMendSafety(parsed.data.message);
        if (safety) {
          await supabaseAdmin.from("mend_safety_events").insert({ org_id: settings.orgId, category: safety });
          return fixed(mendSafetyResponse(safety).replace("You can also reach the HBT team through the discovery-call page.", "Tap 'Book a call' below to talk with our team."), [], true, safety);
        }

        try { const { rebuildProgramsSource } = await import("@/lib/mend/programs.server"); await rebuildProgramsSource(supabaseAdmin, settings.orgId); } catch (e) { console.error("programs source refresh failed", e instanceof Error ? e.message : e); }
        const { count: sourceCount } = await supabaseAdmin.from("mend_sources").select("id", { count: "exact", head: true }).eq("org_id", settings.orgId).eq("status", "indexed");
        if (!sourceCount) return fixed(WIDGET_HANDOFF, [], true);
        const [vector] = await embedTexts([prompt]);
        if (!vector) throw new Error("Embedding service returned no vector");
        const { data: matches, error: matchError } = await supabaseAdmin.rpc("match_mend_chunks_scoped", { _org: settings.orgId, _embedding: JSON.stringify(vector), _count: 8, _scope: "public", _owned: [], _uid: null as unknown as string });
        if (matchError) throw new Error(`Knowledge search failed: ${matchError.message}`);
        const relevant = (matches ?? []).filter((row) => row.similarity >= 0.28);
        if (!relevant.length) return fixed(WIDGET_HANDOFF, [], true);
        const sourceIds = [...new Set(relevant.map((row) => row.source_id))];
        const { data: sourceRows } = await supabaseAdmin.from("mend_sources").select("id, title, source_type, source_url, lesson_id, audience, podcast_episode_id, display_title").in("id", sourceIds).eq("org_id",settings.orgId);
        const episodeIds = (sourceRows ?? []).flatMap((s) => s.podcast_episode_id ? [s.podcast_episode_id] : []);
        const { data: episodes } = episodeIds.length ? await supabaseAdmin.from("podcast_episodes").select("id, title, apple_url, spotify_url, published").in("id", episodeIds).eq("org_id", settings.orgId) : { data: [] };
        const sourceMap = new Map((sourceRows ?? []).map((row) => [row.id, row]));
        const citations: { sourceId: string; title: string; type: string; url: string | null; locked: boolean }[] = [];
        const excerpts: string[] = [];
        for (const row of relevant) {
          const source = sourceMap.get(row.source_id);
          // Tier filter (public only) already ran in SQL before ranking; lessons are never excerpted for visitors.
          if (!source || source.lesson_id) continue;
          if (source.source_type === "programs") {
            // Reuse factual program information, never member navigation or support contacts.
            const background = row.content.split("\n").filter((line) => !/\/|Get Help|Get Credits|dashboard|Email:|Phone:|GHL|## Getting help|## Creating an account/i.test(line)).join("\n");
            excerpts.push(`[Background program information, do not cite]\n${background}`);
            continue;
          }
          const episode = (episodes ?? []).find((e) => e.id === source.podcast_episode_id);
          if (source.podcast_episode_id && !episode?.published) continue;
          const title = publicSourceTitle(episode?.title ?? source.display_title ?? source.title);
          const url = source.source_type === "file" ? null : publicSourceUrl(source.source_url) ?? publicSourceUrl(episode?.apple_url ?? episode?.spotify_url);
          if (!citations.some((c) => c.sourceId === source.id)) citations.push({ sourceId: source.id, title, type: source.source_type, url, locked: false });
          excerpts.push(`[Public source: ${title}]\n${row.content}`);
        }
        if (!excerpts.length) return fixed(WIDGET_HANDOFF, [], true);

        let firstName = "visitor";
        if (session.visitor_id) {
          const { data: v } = await supabaseAdmin.from("guide_visitors").select("first_name").eq("id", session.visitor_id).maybeSingle();
          if (v?.first_name) firstName = v.first_name;
        }
        const { data: name } = await supabaseAdmin.from("mend_settings").select("display_name, tagline").eq("org_id", settings.orgId).maybeSingle();
        const { data: historyRows } = await supabaseAdmin.from("guide_messages").select("role, content").eq("session_id", session.id).order("created_at", { ascending: false }).limit(20);
        const history: UIMessage[] = (historyRows ?? []).reverse().map((row, i) => ({ id: `h${i}`, role: row.role as "user" | "assistant", parts: [{ type: "text", text: row.content }] }));

        const aiKey = process.env['LOVABLE_API_KEY'];
        if (!aiKey) throw new Error("LOVABLE_API_KEY is not configured");
        const run = createLovableAiGatewayRunIdFetch(request.headers.get("X-Lovable-AIG-Run-ID") ?? undefined);
        const provider = createOpenAI({ name: "lovable", apiKey: aiKey, baseURL: LOVABLE_AI_BASE_URL, headers: { "Lovable-API-Key": aiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" }, fetch: run.fetch });
        const result = streamText({
          model: provider.responses("openai/gpt-6-astra"),
          system: widgetSystemPrompt(name?.display_name ?? "Healing Guide", name?.tagline ?? "an HBT guide", firstName, excerpts),
          messages: await convertToModelMessages(history),
          providerOptions: { openai: { forceReasoning: true, reasoningEffort: "medium", reasoningSummary: "auto", store: false, include: ["reasoning.encrypted_content"] } },
          maxRetries: 2,
          abortSignal: request.signal,

        });
        // Buffer output before displaying it so internal navigation/filenames cannot leak in a partial delta.
        const id = crypto.randomUUID();
        const stream = createUIMessageStream({ execute: async ({ writer }) => {
          let text: string;
          try {
            text = sanitizeWidgetAnswer(await result.text);
            if (!text.trim()) throw new Error("The AI returned an empty answer");
            await recordGuideOk(supabaseAdmin, settings.orgId);
          } catch (e) {
            await recordGuideFailure(supabaseAdmin, settings.orgId, "website", e);
            writer.write({ type: "text-start", id }); writer.write({ type: "text-delta", id, delta: GUIDE_OUTAGE_MESSAGE }); writer.write({ type: "text-end", id });
            writer.write({ type: "data-widget", data: { handoff: false, sources: [], counted: false } });
            // A failed answer should not use up one of the visitor's free questions.
            await supabaseAdmin.from("guide_sessions").update({ question_count: session.question_count }).eq("id", session.id);
            return;
          }
          const handoff = needsWidgetHandoff(text);
          writer.write({ type: "text-start", id });
          writer.write({ type: "text-delta", id, delta: text });
          writer.write({ type: "text-end", id });
          writer.write({ type: "data-widget", data: { handoff, sources: citations, counted: true } });
          await saveAssistant(text, citations, handoff);
        } });
        return streamWithCors(createUIMessageStreamResponse({ stream }), origin);
}
