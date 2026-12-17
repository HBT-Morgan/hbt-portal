import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { clientFor, ensureContact } from "@/lib/ghl/service.server";
import { generateSlots, type Override, type WeeklyHours } from "./time";

type Admin = SupabaseClient<Database>;
type Therapist = Database["public"]["Tables"]["therapists"]["Row"];
export type ProviderKind = "ghl" | "simulated";
type Deps = { fetch?: typeof fetch | undefined };

export const CANCEL_WINDOW_HOURS = 24;

export class BookingError extends Error {
  constructor(public code: "NO_CREDITS" | "NOT_SELF_SERVE" | "NO_CALENDAR" | "SLOT_TAKEN" | "SLOT_UNAVAILABLE" | "POLICY" | "NOT_FOUND" | "LOCKED" | "PROVIDER", message: string) { super(message); }
}

/** A therapist with a linked GHL calendar uses GHL; otherwise the portal's simulated calendar. */
export const providerKind = (t: Pick<Therapist, "ghl_calendar_id">): ProviderKind => (t.ghl_calendar_id ? "ghl" : "simulated");

export type CalendarProvider = {
  kind: ProviderKind;
  slots(from: Date, to: Date, opts?: { ignoreSessionId?: string; minNoticeHours?: number }): Promise<string[]>;
  /** Returns the external appointment id (GHL) or null (simulated). */
  create(s: { userId: string; startsAt: Date; endsAt: Date }): Promise<string | null>;
  update(externalId: string | null, s: { startsAt: Date; endsAt: Date }): Promise<void>;
  cancel(externalId: string | null): Promise<void>;
};

async function loadTherapist(admin: Admin, id: string) {
  const { data } = await admin.from("therapists").select("*").eq("id", id).maybeSingle();
  if (!data || !data.active) throw new BookingError("NOT_FOUND", "Therapist not available");
  return data;
}

export function providerFor(admin: Admin, t: Therapist, deps: Deps = {}): CalendarProvider {
  const kind = providerKind(t);
  const rulesBase = { timezone: t.timezone, weekly: t.weekly_hours as WeeklyHours, sessionMinutes: t.session_minutes, bufferMinutes: t.buffer_minutes, minNoticeHours: t.min_notice_hours, maxDaysOut: t.max_days_out };

  if (kind === "simulated") {
    return {
      kind,
      async slots(from, to, opts = {}) {
        const [{ data: ov }, { data: busy }] = await Promise.all([
          admin.from("therapist_overrides").select("date, hours").eq("therapist_id", t.id),
          admin.from("sessions").select("id, starts_at, ends_at").eq("therapist_id", t.id).in("status", ["booked", "confirmed"]).gte("starts_at", new Date(from.getTime() - 86400e3).toISOString()).lte("starts_at", to.toISOString()),
        ]);
        const b = (busy ?? []).filter((s) => s.id !== opts.ignoreSessionId).map((s) => ({ start: new Date(s.starts_at), end: new Date(s.ends_at ?? new Date(new Date(s.starts_at).getTime() + t.session_minutes * 60e3).toISOString()) }));
        return generateSlots({ ...rulesBase, minNoticeHours: opts.minNoticeHours ?? t.min_notice_hours, overrides: (ov ?? []) as Override[] }, b, from, to);
      },
      // Simulated calendars live only in the portal: never call GHL.
      create: async () => null,
      update: async () => undefined,
      cancel: async () => undefined,
    };
  }

  const ghl = async () => {
    const c = await clientFor(admin, t.org_id, { fetch: deps.fetch });
    if (!c) throw new BookingError("PROVIDER", "Calendar is not connected right now. Please try again later.");
    return c;
  };
  return {
    kind,
    async slots(from, to, opts = {}) {
      const res = await (await ghl()).getFreeSlots(t.ghl_calendar_id!, from, to, t.timezone);
      const earliest = Date.now() + (opts.minNoticeHours ?? t.min_notice_hours) * 3600e3;
      return Object.values(res).flatMap((d) => (d && typeof d === "object" && "slots" in d ? d.slots : []))
        .map((s) => new Date(s).toISOString()).filter((s) => new Date(s).getTime() >= earliest);
    },
    async create(s) {
      const c = await ghl();
      const contactId = await ensureContact(admin, c, t.org_id, s.userId);
      const appt = await c.createAppointment({ calendarId: t.ghl_calendar_id!, contactId, startTime: s.startsAt.toISOString(), endTime: s.endsAt.toISOString(), ...(t.ghl_user_id ? { assignedUserId: t.ghl_user_id } : {}), title: "1-on-1 Therapy Session" });
      return appt.id;
    },
    async update(id, s) { if (id) await (await ghl()).updateAppointment(id, { startTime: s.startsAt.toISOString(), endTime: s.endsAt.toISOString() }); },
    async cancel(id) { if (id) await (await ghl()).cancelAppointment(id); },
  };
}

const externalId = (s: { provider: string; ghl_appointment_id: string }) => (s.provider === "ghl" && !s.ghl_appointment_id.startsWith("portal-") ? s.ghl_appointment_id : null);

type TypeRow = Database["public"]["Tables"]["therapist_session_types"]["Row"];

/** The session type to book (defaults to the therapist's Standard session). */
export async function loadType(admin: Admin, therapistId: string, typeId?: string | null) {
  const q = admin.from("therapist_session_types").select("*").eq("therapist_id", therapistId);
  const { data } = await (typeId ? q.eq("id", typeId) : q.eq("is_standard", true)).maybeSingle();
  if (!data || !data.active) throw new BookingError("NOT_FOUND", "That session type isn't available");
  return data;
}

/** Therapist as seen by the calendar for one session type: the type's calendar and length. */
export function typedTherapist(t: Therapist, type: TypeRow): Therapist {
  const calendar = type.ghl_calendar_id || (type.is_standard ? t.ghl_calendar_id : null);
  if (type.booking_mode === "team_scheduled") throw new BookingError("NOT_SELF_SERVE", "Our team will contact you to schedule.");
  if (!calendar && !t.is_mock) throw new BookingError("NO_CALENDAR", "Booking opens soon, we'll contact you.");
  return { ...t, ghl_calendar_id: calendar, session_minutes: type.minutes };
}

export async function listSlotsCore(admin: Admin, therapistId: string, from: Date, to: Date, deps: Deps & { asAdmin?: boolean; sessionTypeId?: string | null } = {}) {
  const t = await loadTherapist(admin, therapistId);
  const type = await loadType(admin, therapistId, deps.sessionTypeId);
  return providerFor(admin, typedTherapist(t, type), deps).slots(from, to, deps.asAdmin ? { minNoticeHours: 0 } : {});
}

async function sessionType(admin: Admin, orgId: string) {
  const { data } = await admin.from("session_types").select("id, duration_minutes").eq("org_id", orgId).eq("active", true).order("created_at").limit(1).maybeSingle();
  return data;
}

export async function bookCore(admin: Admin, a: { orgId: string; userId: string; therapistId: string; sessionTypeId?: string | null; startsAt: string; consume: boolean; asAdmin?: boolean; isTest?: boolean }, deps: Deps = {}) {
  const type = await loadType(admin, a.therapistId, a.sessionTypeId);
  const t = typedTherapist(await loadTherapist(admin, a.therapistId), type);
  const provider = providerFor(admin, t, deps);
  const start = new Date(a.startsAt);
  if (Number.isNaN(start.getTime())) throw new BookingError("SLOT_UNAVAILABLE", "Invalid time");
  const slots = await provider.slots(new Date(start.getTime() - 60e3), new Date(start.getTime() + 60e3), a.asAdmin ? { minNoticeHours: 0 } : {});
  if (!slots.includes(start.toISOString())) throw new BookingError("SLOT_UNAVAILABLE", "That time is no longer available. Please pick another.");
  const legacyType = await sessionType(admin, a.orgId);
  const end = new Date(start.getTime() + t.session_minutes * 60e3);

  const { data: id, error } = await admin.rpc("book_session_tx", {
    _org: a.orgId, _user: a.userId, _therapist: t.id, _type: (legacyType?.id ?? null) as string, _starts: start.toISOString(), _ends: end.toISOString(),
    _provider: provider.kind, _consume: a.consume, _is_test: !!a.isTest, _ttype: type.id,
  });
  if (error) {
    if (error.message.includes("NO_CREDITS")) throw new BookingError("NO_CREDITS", `You need a ${type.name} with this therapist to book. Use Buy sessions first.`);
    if (error.code === "23P01" || error.message.includes("no_double_booking")) throw new BookingError("SLOT_TAKEN", "That time was just taken. Please pick another.");
    throw new Error(error.message);
  }
  try {
    const ext = await provider.create({ userId: a.userId, startsAt: start, endsAt: end });
    if (ext) await admin.from("sessions").update({ ghl_appointment_id: ext, ghl_calendar_id: t.ghl_calendar_id }).eq("id", id);
  } catch (e) {
    await admin.rpc("cancel_session_tx", { _session: id, _refund: true });
    throw e instanceof BookingError ? e : new BookingError("PROVIDER", "We couldn't reach the calendar. Your credit was not used.");
  }
  return { sessionId: id as string, provider: provider.kind };
}

async function loadSession(admin: Admin, id: string) {
  const { data } = await admin.from("sessions").select("*").eq("id", id).maybeSingle();
  if (!data) throw new BookingError("NOT_FOUND", "Session not found");
  if (data.paid_payment_id) throw new BookingError("LOCKED", "This session is in a paid payroll period.");
  return data;
}

const insideWindow = (startsAt: string) => new Date(startsAt).getTime() - Date.now() < CANCEL_WINDOW_HOURS * 3600e3;

export async function rescheduleCore(admin: Admin, a: { sessionId: string; userId?: string; startsAt: string; asAdmin?: boolean }, deps: Deps = {}) {
  const s = await loadSession(admin, a.sessionId);
  if (!a.asAdmin && s.member_user_id !== a.userId) throw new BookingError("NOT_FOUND", "Session not found");
  if (!["booked", "confirmed"].includes(s.status)) throw new BookingError("POLICY", "Only upcoming sessions can be rescheduled.");
  if (!a.asAdmin && insideWindow(s.starts_at)) throw new BookingError("POLICY", `Sessions can only be changed more than ${CANCEL_WINDOW_HOURS} hours before they start.`);
  if (s.schedule_task_id && !a.asAdmin) throw new BookingError("POLICY", "Our team schedules this session. Please contact the HBT team to change it.");
  const raw = await loadTherapist(admin, s.therapist_id!);
  const t = s.schedule_task_id ? { ...raw, ghl_calendar_id: null } : typedTherapist(raw, await loadType(admin, s.therapist_id!, s.therapist_session_type_id));
  const provider = providerFor(admin, t, deps);
  const start = new Date(a.startsAt);
  const slots = s.schedule_task_id ? [start.toISOString()] : await provider.slots(new Date(start.getTime() - 60e3), new Date(start.getTime() + 60e3), { ignoreSessionId: s.id, ...(a.asAdmin ? { minNoticeHours: 0 } : {}) });
  if (!slots.includes(start.toISOString())) throw new BookingError("SLOT_UNAVAILABLE", "That time is no longer available. Please pick another.");
  const end = s.schedule_task_id && s.ends_at ? new Date(start.getTime() + (new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime())) : new Date(start.getTime() + t.session_minutes * 60e3);
  const { error } = await admin.from("sessions").update({ starts_at: start.toISOString(), ends_at: end.toISOString(), updated_at: new Date().toISOString() }).eq("id", s.id);
  if (error) {
    if (error.code === "23P01") throw new BookingError("SLOT_TAKEN", "That time was just taken. Please pick another.");
    throw new Error(error.message);
  }
  try {
    await provider.update(externalId(s), { startsAt: start, endsAt: end });
  } catch {
    await admin.from("sessions").update({ starts_at: s.starts_at, ends_at: s.ends_at, updated_at: new Date().toISOString() }).eq("id", s.id);
    throw new BookingError("PROVIDER", "We couldn't reach the calendar. Your session was not changed.");
  }
  return { ok: true };
}

export async function cancelCore(admin: Admin, a: { sessionId: string; userId?: string; asAdmin?: boolean; refund?: boolean }, deps: Deps = {}) {
  const s = await loadSession(admin, a.sessionId);
  if (!a.asAdmin && s.member_user_id !== a.userId) throw new BookingError("NOT_FOUND", "Session not found");
  if (!["booked", "confirmed"].includes(s.status)) throw new BookingError("POLICY", "Only upcoming sessions can be cancelled.");
  if (!a.asAdmin && insideWindow(s.starts_at)) throw new BookingError("POLICY", `Sessions can only be cancelled more than ${CANCEL_WINDOW_HOURS} hours before they start. Please contact the HBT team.`);
  const refund = a.asAdmin ? a.refund !== false : true;
  const { data: refunded, error } = await admin.rpc("cancel_session_tx", { _session: s.id, _refund: refund });
  if (error) throw new Error(error.message);
  if (s.therapist_id) {
    const t = await loadTherapist(admin, s.therapist_id).catch(() => null);
    if (t) await providerFor(admin, t, deps).cancel(externalId(s)).catch(() => undefined);
  }
  return { refunded: !!refunded };
}

/**
 * Admin books one owed session of a "To schedule" task as one or more appointments (can be on different days).
 * The paid price is split evenly across the appointments for payroll. Uses the type's GHL calendar when set.
 */
export async function scheduleTaskCore(admin: Admin, a: { taskId: string; appointments: { startsAt: string; endsAt: string }[] }, deps: Deps = {}) {
  const { data: task } = await admin.from("session_schedule_tasks").select("*").eq("id", a.taskId).maybeSingle();
  if (!task || task.status !== "open") throw new BookingError("NOT_FOUND", "Nothing left to schedule for this client.");
  const raw = await loadTherapist(admin, task.therapist_id).catch(() => null);
  if (!raw) throw new BookingError("NOT_FOUND", "Therapist not available");
  const { data: type } = await admin.from("therapist_session_types").select("*").eq("id", task.session_type_id).single();
  const t = { ...raw, ghl_calendar_id: type?.ghl_calendar_id ?? null };
  const provider = providerFor(admin, t, deps);
  const appts = a.appointments.map((x) => ({ start: new Date(x.startsAt), end: new Date(x.endsAt) }));
  if (!appts.length || appts.some((x) => Number.isNaN(x.start.getTime()) || Number.isNaN(x.end.getTime()) || x.end <= x.start)) throw new BookingError("SLOT_UNAVAILABLE", "Check the appointment times.");
  const { data: ids, error } = await admin.rpc("schedule_task_book", { _task: task.id, _starts: appts.map((x) => x.start.toISOString()), _ends: appts.map((x) => x.end.toISOString()), _provider: provider.kind });
  if (error) {
    if (error.code === "23P01" || error.message.includes("no_double_booking")) throw new BookingError("SLOT_TAKEN", "One of those times overlaps another session for this therapist.");
    if (error.message.includes("NOTHING_OWED") || error.message.includes("NO_CREDITS")) throw new BookingError("NO_CREDITS", "This client has no sessions of this type left to schedule.");
    throw new Error(error.message);
  }
  const created = (ids ?? []) as string[];
  try {
    for (let i = 0; i < created.length; i++) {
      const ext = await provider.create({ userId: task.user_id, startsAt: appts[i]!.start, endsAt: appts[i]!.end });
      if (ext) await admin.from("sessions").update({ ghl_appointment_id: ext, ghl_calendar_id: t.ghl_calendar_id }).eq("id", created[i]!);
    }
  } catch (e) {
    for (const id of created) await admin.rpc("cancel_session_tx", { _session: id, _refund: false });
    await admin.from("session_credit_ledger").insert({ org_id: task.org_id, user_id: task.user_id, delta: 1, reason: "schedule_failed_refund", lot_id: task.lot_id, dedupe_key: `task-refund:${created[0]}`, is_test: task.is_test });
    await admin.from("session_schedule_tasks").update({ sessions_owed: task.sessions_owed, status: "open" }).eq("id", task.id);
    throw e instanceof BookingError ? e : new BookingError("PROVIDER", "We couldn't reach the calendar. Nothing was booked.");
  }
  return { sessionIds: created };
}
