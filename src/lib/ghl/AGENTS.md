# GHL rules
- Pure client with injectable fetch + service layer; token AES-GCM encrypted in `ghl_connections` (no client grants), read only by server code.
- Inbound `/api/public/ghl/webhook` (v2 product + legacy course payload) and `/api/public/ghl/appointments`: `x-webhook-secret`, rate limited, 64KB cap; idempotent via entitlement transitions + `webhook_receipts`/event_id dedupe.
- Outbound events go to `ghl_outbox`, processed with backoff + dead-letter by cron or admin button; stay pending while disconnected.

- Free Tools intake stores a private short-lived delivery payload and enqueues `free_tools_delivery`; worker claims it before email/webhook effects. Only GHL webhook hosts are accepted; redirects disabled, idempotency header set. Success clears payload; daily cleanup clears failures after seven days.
- Self-serve session types get portal-created GHL calendars (`calendars.server.ts`): round-robin assigned to the therapist's one GHL user, settings copied from their Standard calendar; the portal only edits/disables calendars it created (`ghl_calendar_auto`), never deletes. Real calls log via `clientFor`.
- Contacts are upserted (`upsertGhlContact`): stored id, then email, then phone, else create; contact_sync pushes current profile name/phone and adds an optional `source_tag`. The outbox skips `qa-…@hbt.example` and `agent-test+…@example.com` accounts so test users never reach GHL.
