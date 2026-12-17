# Roadmap

## Guide outage, background uploads, phone + GHL
- [x] Guide root cause found, failure logging + admin banner, outage message
- [x] Upload tray (3 concurrent, retry, auto-attach, tab-close warning)
- [x] Required phone on all public forms, two-skip prompt, GHL upsert with source tags, Clients phone + View in GHL
- [ ] Website Guide answers from the knowledge base (blocked: waiting on the user's choice about marking sources Public)

## Workshop registration cutoff
- [x] Align timezone-aware default/override cutoffs in website, member portal and both booking request overloads
- [x] Admin effective close/override, 27 unit checks, 19 booking checks, 18 relative-date checks and phone/admin/member browser checks; fixtures removed; live endpoint excludes Nov 20–22
- [x] Verified registration cutoff changes ready for publication; deployment requested after saved commit

## Workshop widget follow-ups
- [x] Observe later inserts and expose refresh with one cached fetch per slug/page
- [x] Form date selects, format filters, disabled dates and hidden-label synchronization
- [x] Admin examples and copy buttons; delayed insertion/cache/form/fallback browser QA and 18 regression checks; fixtures removed
- [ ] Confirm publication of widget follow-ups (deployment confirmation pending)

## Website workshop dates
- [x] Public projected dates with origin gating and five-minute caching; private API caching remains disabled
- [x] Shadow-DOM list/chips/compact, next-date/day embeds and fallback
- [x] Admin snippets, 18 unit checks, public endpoint QA and 390px/admin browser verification; fixtures removed
- [ ] Confirm publication of website workshop date endpoint and script

## Healing Guide upload recovery
- [x] Recovered all ten stalled DOCX sources; 138 previously indexed sources checked unchanged
- [x] Text-only DOCX extraction, eight-chunk checkpoints, ten-minute recovery, shared AI pause and readable failures
- [x] Private range-remuxed media transcription in ninety-second batches; per-file skip reasons
- [x] 18 processing tests, 26 tier checks and 24 privacy checks; actual DOCX/WAV browser uploads and phone layout; fixtures removed
- [ ] Confirm latest published upload screens and live media uploads (blocked: live check still served the previous release after publish request)
- [ ] Identify the skipped Beta Male file extension (blocked: old queue discarded skipped filenames/extensions; original file must be re-added)

## HBT Portal
- [x] Admin → Workshops: editor, dates (seats/formats/windows/sold out/cancel), registrations (add/move/CSV/attendance); member pages, checkout and Guide read workshop records
- [x] Admin → Programs: bundles with inclusions, nesting, prices/plans, status/badge, grant/apply/archive; Home + Stripe + Guide read programs; 18 grant checks, 5 rule checks, browser checks; publication requested
- [x] Lesson media: editor images, lesson audio + audio resources, thumbnails, resumable 2 GB uploads, remembered video/audio position; browser and storage checks passed; publication requested
- [x] Staff idle/lifetime settings extended; member limits preserved; 97 security, 46 team, 18 unit checks and real password/TOTP reload/403 browser verification passed
- [ ] Publish verified session policy
- [ ] Trusted-device MFA restoration, duration settings and per-user trust revocation (blocked: auth provider cannot upgrade aal1 with an application cookie; no misleading trust controls shipped)
- [x] Rename staff to Therapists and preserve legacy routes
- [x] Healing Guide private openable file sources, replacement and signed member access
- [x] Preferred therapists and waiting lists, staff views, notifications and GHL sync
- [x] New flows verified with disposable accounts: 17 new checks, security/booking/guide/GHL/widget/team/signup/intake regressions and desktop/phone browser checks
- [ ] Publish verified therapist, guide-file and waitlist changes
- [ ] Verify live waitlist email/GHL delivery (blocked: production delivery not exercised in QA)
- [x] Fixed single/pack Get Credits options, matching workflow examples and Healing Guide source refresh; 6 purchase tests, 53 credit/booking checks and 24 Healing Guide checks passed; desktop/phone checkout-prefill flow verified; publication requested
- [x] Load exact approved quiz questions/titles, safety interstitial and optional communication SMS consent; result placeholders unchanged; scoring/consent and website intake QA plus desktop/phone flows verified; publication requested
- [x] Clarification: website quiz arrivals show saved results; Free Resources prioritizes See your result / secondary Retake; intake 48/48 and portal quiz 65/65 checks passed, desktop/phone verified; publication requested
- [x] Open templates to every member; editable portal quizzes and private history; navigation/home/source updates; 65 new checks and all 11 regressions passed, desktop/phone flow verified; publication requested
- [x] Free Tools intake, private resources/results, admin content/settings, auth return links; 45 new checks + all ten regressions and signed-in desktop/phone checks; not published
- [ ] Free Tools approved PDFs/audio/result copy and webhook URL (blocked: Josh supplies content and GHL URL)
- [ ] Free Tools production email/GHL delivery and response-time verification (blocked: real delivery needs separate production testing)
- [x] Widget fix round: website-aware answers, safe formatting/citations, handoff, question gate, linked Healing Guide history, full-page continuation, QA; publication requested after final checks
- [x] Fixed email branding independent of project name; all six HTML/plain-text renders verified
- [x] Products, access, learning, resources, podcast, sessions, payroll, workshop, Healing Guide, profile, support, integrations, navigation, therapists, security
- [x] DB-level MFA (aal2) for admins/therapists + tests
- [x] IP+account sign-in throttling + global per-IP + tests
- [x] Therapist mobile bottom tab bar
- [x] Scheduled jobs: Healing Guide retention daily, GHL outbox every 5 min; last-run on Security page
- [x] Branded auth emails (activate once sender domain DNS verifies)
- [x] Security checklist live items
- [x] Audit log is_test flag, toggle, export exclusion
- [x] Public self-serve sign-up (/signup): free tier, email confirmation, GHL portal_signup event, abuse gate, admin toggle
- [x] Public website Healing Guide widget: embeddable script, origin/key validation, 3-question lead gate, GHL lead outbox, retention, admin Website tab, member conversation view
- [ ] Validate real GHL booking when production calendars are ready
- [ ] Verify production outbox wake-ups after deployment (blocked: production deployment confirmation)

- [x] Member home rebuilt to approved design (real data, optional workshop "Before you arrive" checklist)
