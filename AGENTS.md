<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Public workshop website data uses an HBT-pinned, origin-gated projection RPC through a publishable client; only public schedules and aggregate availability leave the database, never attendees, prices or joining links.
- Workshop registration uses equivalent timezone-aware pure helpers in SQL and TypeScript, with the SQL helper shared by the public projection and booking RPC; the legacy request overload delegates to the guarded request so no enrollment path bypasses the cutoff.
- Workshop embeds share one response promise per slug per page; inserted hosts and form pickers reuse it, and refresh rescans without refetching so dynamic forms cannot multiply requests.
- Healing Guide file jobs use private leases and atomic chunk/transcript checkpoints, with range-remuxed audio and bounded AI batches; expired uncertain inference pauses rather than replaying billed work.
- Auth email templates do not accept a site-name prop; managed email HTML and plain text come from the same rendered element to keep branding independent of project settings.
- Multi-tenant by `org_id` on every content table; RLS via security-definer `is_org_admin` / `has_*_access` functions; triggers force child rows to share their course's `org_id` — tenant isolation without app checks.
- Only the HBT org is served, pinned by `HBT_ORG_SLUG` (never hostname/input); member routes are top-level under `_authenticated/_portal`; `/o/$slug/*` only redirects.
- Branding = global tokens in `src/styles.css`; pages use tokens, not hex.
- Member data uses the browser client under RLS; user creation is server-only (`members.server.ts`); `org_members` inserts are Super Admin only, Client Admins use `addMember`.
- Super admin = `platform_admins`; public signup is gated by security settings; website Free Tools intake bypasses that toggle for free membership only.
- Access = active enrollment OR active entitlement to a product linking the item, enforced in DB functions; UI checks are convenience only. All sections always on; `org_modules` only feeds DB functions.
- Private buckets `lesson-files`, `downloads`, `avatars` (`{org_id or user_id}/...`) served via signed URLs after access checks; public `branding` for logos.
- Video is `video_type` + `video_url` so providers can swap. Lesson images are stored as `hbt-file:<path>` tokens and signed only at render; lesson-files uploads go through TUS (`resumable-upload.ts`) and the bucket insert policy allowlists extensions.
- GHL rules live in `src/lib/ghl/AGENTS.md`; scheduling/credits/payroll in `src/lib/scheduling/AGENTS.md`; Healing Guide in `src/lib/mend/AGENTS.md`; QA in `scripts/AGENTS.md`.
- Event `join_url` has no column grant (only `event_join_urls()`); workshop date picks are member requests until an admin confirms.
- Staff privileges (`is_org_admin`, `is_super_admin`, `is_therapist`, `is_partner`, partner RPCs) require `mfa_ok()` (aal2 for user JWTs); `my_staff_roles()` exposes the caller's own role so enrollment stays reachable at aal1.
- Staff absolute expiry is checked against the primary authentication timestamp in JWT AMR at the database boundary; refreshing preserves existing aal2, but application cookies must never upgrade aal1 or bypass MFA.
- Sign-in throttling is keyed on IP+account plus a per-IP ceiling (`auth_throttle`), never per-account alone, so nobody can lock out another user by email.
- Free Tools rules: private drafts/quiz submissions are owner-only, aggregate-only admin RPC; intake uses durable GHL outbox for email/webhook delivery, never returns an existing-account token or overwrites existing identity details.
- Free templates use member-scoped asset/storage access, not website claim records; portal quizzes use validated editable definitions and server-computed scores so client answers cannot forge outcomes.
- Approved quiz content is a source fixture for loading and QA only; runtime quizzes read editable database definitions. Portal communication consent reuses private Free Tools consent records and authenticated profile updates.
- Jobs: Healing Guide retention runs daily in pg_cron; the GHL outbox is woken by an insert trigger (pg_net → `/api/public/cron/ghl-outbox` with a DB-held token) plus an hourly retry sweep; results land in `job_runs`.
- Session purchase options and workflow examples share pure pricing helpers; current GHL checkout links receive contact prefill only and GHL workflows grant credits until Stripe checkout replaces them.
- Payments are moving to Stripe inside the portal (owner-supplied `STRIPE_SECRET_KEY`, server-only); Stripe becomes the payments source of truth and transactions sync to GHL contacts via the outbox, so the legacy GHL entitlement webhook stays working during migration.
- Keep Vite on the supported 7.x engine and exact entities aliases for email rendering; the 8.x dependency optimizer stalled browser startup in this project.
- Therapist routes are canonical; legacy partner routes redirect, while internal partner roles/RPCs stay stable to preserve authorization.
- Guide file originals stay private; citation metadata contains source IDs only and opening rechecks membership/access and the file toggle before issuing a two-minute URL.
- Waiting lists use restricted server mutations and minimum-necessary therapist RPCs; slot-change callbacks and nightly reconciliation send recipient-specific app emails, independently of GHL tag synchronization.
- Stripe checkout is gated by `session_pricing.stripe_checkout_enabled` (Admin → Payments, default off), checked in UI and refused server-side; when off, members use legacy GHL checkout links so no purchase button can error.
- Retired Free Tools slugs map via `RESOURCE_SLUG_ALIASES` at intake (logged as a warning) so old website forms keep working; DB checks/policies list only current slugs.
- Workshop length and daily hours live on each `event_dates` row (`days`, `start_time`, `end_time`, `timezone`); copy reads them via `src/lib/workshop.ts`, never hardcoded day counts.
- Programs are the catalog source of truth, stored in `products` (UI says Programs; slugs stable for GHL/Stripe). Every grant (GHL, Stripe, manual) goes through `applyProductAccess`, which also grants nested programs (`product_includes`, cycle-checked in DB) with `granted_via` so revokes only remove those; course/group/collection links stay live for holders.
- Workshops are `program_events` of kind `workshop`/`intensive`, managed in Admin → Workshops; `/workshop` shows the one with slug `live-couples-workshop`. Member pickers, checkout and the request RPC all gate dates through `workshop_date_bookable` (status, sold out, registration window, format, seats); dates with registrations are cancelled and flagged for follow-up, never deleted (DB trigger).
- Website quiz widget: /widget/quiz.js (shadow DOM) reads /api/public/free-tools/quiz/$slug (labels only, answers by option index); every quiz intake is re-scored server-side from quiz_definitions in public-quiz.server.ts before validation.

- Admin uploads run in a module-level tray (`src/lib/uploads/tray.ts`, max 3 concurrent TUS) that attaches finished files to the lesson row itself, so lesson saves never wait on uploads.
- Phone numbers are US 10-digit stored as +1 via `src/lib/phone.ts`, shared by every public form and the server validators.
