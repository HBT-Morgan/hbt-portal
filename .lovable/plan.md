# Live Workshop and Healing Guide

## Goal
Add a dated, enrollment-aware Live Couples Workshop experience and a private, HBT-grounded AI guide without changing existing offers, booking, payroll, access rules, or real GoHighLevel data.

## Live Workshop
- Add `event_dates` and member event registrations with organization/event consistency checks, admin-only date management, owner-only member registration reads, and protected write helpers. Dates use calendar days as specified; member-facing queries omit dates whose end date has passed.
- Rename the seeded “Couples 3 Day” event to “Live Couples Workshop” without changing its product mapping. Seed October 9–11 and November 20–22, 2026 as open, idempotently.
- Extend Admin → Events with date creation, editing, status, notes, ordering, and per-client confirmed weekend assignment. Members can request an open weekend; this records their preference once and queues a deduplicated `workshop_date_requested` event without contacting GoHighLevel directly.
- Add the prominent Home workshop band immediately after the greeting/program area. It shows the next two open weekends and switches between prospect, choose-a-weekend, requested, and confirmed states.
- Add `/workshop` and navigation entry. Build the ten supplied sections in the existing HBT visual system, use the supplied hotel photo through the project asset flow, lazy-load the booking and Vimeo frames, animate statistics only when visible and motion is allowed, and use the Couple Program purchase URL or the discovery-call fallback.
- Preserve all supplied copy in code while keeping dates in the database. Add unique route metadata for the new page.

## Healing Guide foundation and privacy
- Add pgvector-backed tables for settings, knowledge sources, chunks, threads, messages, feedback, and daily usage. Every new public table receives explicit grants, RLS, and organization consistency checks in the same migration.
- Keep source text, chunks, embeddings, and message administration out of browser/admin access. Members can only read/write/delete their own threads and messages. Admin reporting is exposed only through aggregate security-definer functions, never message text.
- Default settings: name “Healing Guide”, supplied tagline, program-owner access, and 50 messages per member per day. Add a one-time, deduplicated `mend_first_used` outbox mapping; never send prompts or responses to GoHighLevel.
- Create a private knowledge-file bucket scoped to HBT. Admins can add pasted text, supported documents/captions, podcast transcripts, YouTube transcript records, and lesson sources. Use Worker-compatible text extraction, ~800-token chunks with overlap, `google/gemini-embedding-2` full-size vectors, content fingerprints, queued/indexed/failed states, re-index, and delete.
- Add one-click lesson indexing and re-index changed lessons. The knowledge base remains empty until an admin adds a source; no seeded or invented teaching is added.

## Healing Guide retrieval and chat
- Add authenticated server boundaries for source processing, semantic retrieval, thread operations, and streaming chat. Keep the Lovable key, prompts, embeddings, and model calls server-side; use `openai/gpt-6-astra` on Responses with complete history, required reasoning/store options, run-ID propagation, and explicit gateway error handling.
- Apply deterministic crisis-risk screening before retrieval/model use. Suicidal/self-harm, harm-to-others, abuse/domestic-violence, and child-risk messages receive the specified immediate-help response and no normal coaching.
- Enforce access, daily quota, and short-window rate limits server-side. Empty knowledge and no relevant match return fixed HBT-specific fallback messages without invoking general model knowledge.
- Retrieve only indexed HBT chunks with audience-aware ranking. The prompt requires grounded answers, neutral educational language, no diagnosis/legal/medical advice, and source citations. Accessible sources link into the portal; locked masterclass sources expose only the source name, locked state, and a short generated paraphrase—never raw lesson text or snippets.
- Build database-backed threaded chat at `/mend` and `/mend/$threadId`: create, rename, switch, delete, delete-all, starters, streaming responses, Stop, source cards, feedback, access/empty states, and the persistent “Healing Guide is an AI guide, not a therapist.” footer.
- Install and compose AI Elements for the transcript, messages, markdown, citations, loading state, and prompt input, styled with existing HBT tokens. Add Healing Guide to navigation and an entitlement-aware Home card. On mobile, keep the fixed navigation usable by grouping overflow destinations under a More sheet.

## Admin experience
- Add Admin → Healing Guide with Settings, Knowledge, and aggregate Usage views. Settings controls the display name, tagline, audience access, and daily limit.
- Knowledge shows source type, audience, related portal item, indexing state/error, chunk count, and re-index/delete actions. Podcast and lesson editors expose the relevant transcript/index actions without changing their existing publishing behavior.
- Usage shows counts, top sources, and feedback rate only. No admin screen or query can inspect member message content.

## Validation
- Regenerate database types after migration and record the new architecture rules.
- Extend self-cleaning QA with workshop date visibility, entitlement/enrolled states, preference and admin confirmation, outbox dedupe, Healing Guide owner-only threads/messages, admin message denial plus aggregate access, empty knowledge, no-match refusal, crisis categories, program gating, daily/rate limits, source gating, indexing/re-indexing, and mocked AI/embedding calls. Tests never call real GoHighLevel.
- Run the existing HBT, GoHighLevel, booking/payroll, and new Healing Guide/workshop suites, plus lint/type/build checks.
- Browser-check Home, `/workshop`, `/mend`, a persisted thread, and Admin → Healing Guide on desktop and phone widths, including locked, empty, enrolled, modal, and streaming states.

## Assumptions
- “Reserved date” is an admin-confirmed registration; a member selection is a preference until confirmed.
- The HBT team contact in safety/no-match copy uses the portal’s configured support email when present and the existing discovery-call link otherwise; no contact details are invented.
- Past workshop dates remain available to admins for history but are omitted from member callouts and enrollment choices.
