# Scheduling, credits, payroll
- Sessions mirror GHL (scheduling metadata only, no notes). Providers: GHL-calendar therapists use GHL, others the simulated calendar (never calls GHL); `book_session_tx`/`cancel_session_tx` (service role) handle credits atomically; an exclusion constraint blocks double-booking.
- Credits are priced lots (`session_credit_lots`) + ledger; a lot with `therapist_id` books only with that therapist (used before any-therapist lots), null = legacy any-therapist; oldest-first within each; paid unit price is snapshotted onto the session.
- Prices live on `therapist_session_types` (one Standard type per therapist plus others; minutes, price, bundles, calendar, booking mode, sold separately) via pure helpers in `src/lib/session-types.ts`; lots carry `session_type_id` and book only that exact type, untyped legacy lots only a Standard type. `book_session_tx` refuses team-scheduled types; those go through `session_schedule_tasks` + `schedule_task_book`, which splits the paid price evenly across appointments.
- Payroll is integer cents, snapshotted on completion; paid periods lock their sessions.
- No-shows are a status change (trigger logs actor/time in `session_status_log`); only `reverse_no_show()` restores credit. Members get join links only via `my_next_session()` within the 10-minute window.

- Waiting lists use first-come booking, at most five oldest waiting entries notified per availability event; joining uses no credits, booking keeps existing credit checks, and a daily job resets unbooked notifications after seven days.
