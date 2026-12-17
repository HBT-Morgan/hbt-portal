/**
 * Auto-created GHL calendars for self-serve session types. The portal only edits/disables calendars it created
 * (`ghl_calendar_auto`). Calendars are assigned to the therapist's single GHL user, so GHL checks that user's
 * appointments across all their calendars (one person cannot be double-booked).
 */
import type { createGhlClient } from "./client.server";
import { GhlError } from "./client.server";

type Ghl = ReturnType<typeof createGhlClient>;
type Admin = any;

/** Settings copied from the therapist's Standard calendar; everything else is set by the portal. */
export const COPY_KEYS = ["openHours", "availabilities", "enableRecurring", "slotBuffer", "preBuffer", "preBufferUnit", "slotBufferUnit", "appoinmentPerSlot", "appoinmentPerDay", "allowBookingAfter", "allowBookingAfterUnit", "allowBookingFor", "allowBookingForUnit", "allowReschedule", "allowCancellation", "notifications", "locationConfigurations", "autoConfirm", "googleInvitationEmails", "allowGoogleCalendarSync", "stickyContact", "isLivePaymentMode", "notes", "formSubmitType", "formSubmitThanksMessage", "eventTitle", "eventColor", "eventType", "calendarCoverImage", "formId"] as const;

export function calendarName(therapist: string, type: string, minutes: number) {
  return `${therapist} – ${type} (${minutes} min)`;
}

/** Pure payload builder (tested). */
export function buildCalendarPayload(base: Record<string, unknown> | null, a: { therapist: string; type: string; minutes: number; ghlUserId: string; slug: string }) {
  const copied: Record<string, unknown> = {};
  for (const k of COPY_KEYS) if (base && base[k] !== undefined) copied[k] = base[k];
  const baseMember = ((base?.["teamMembers"] as Record<string, unknown>[] | undefined) ?? []).find((m) => m["userId"] === a.ghlUserId) ?? {};
  return {
    ...copied,
    name: calendarName(a.therapist, a.type, a.minutes),
    description: `${a.type} with ${a.therapist}. Created by the HBT Portal.`,
    calendarType: "round_robin",
    teamMembers: [{ ...baseMember, userId: a.ghlUserId, priority: 0.5, isPrimary: true }],
    slotDuration: a.minutes, slotDurationUnit: "mins",
    slotInterval: 30, slotIntervalUnit: "mins",
    widgetSlug: `hbt-${a.slug}-${a.minutes}`.slice(0, 60),
    isActive: true,
  };
}

export class CalendarSetupError extends Error {}

function explain(e: unknown) {
  if (e instanceof GhlError && (e.status === 401 || e.status === 403)) return "The GoHighLevel token is missing the calendars.write permission. In GoHighLevel, edit the Private Integration and turn on Calendars (write), then save the new token in Admin → Integrations.";
  if (e instanceof GhlError && e.status === 422) return `GoHighLevel rejected the calendar settings: ${e.message}`;
  return e instanceof Error ? `GoHighLevel calendar error: ${e.message}` : "GoHighLevel calendar error";
}

/** Create, update length, or disable the type's calendar. Returns what happened; throws CalendarSetupError with an admin-readable reason. */
export async function syncTypeCalendar(admin: Admin, ghl: Ghl | null, typeId: string): Promise<{ action: "created" | "updated" | "disabled" | "none"; calendarId: string | null }> {
  const { data: ty } = await admin.from("therapist_session_types").select("id, name, slug, minutes, active, booking_mode, is_standard, ghl_calendar_id, ghl_calendar_auto, therapists(display_name, active, ghl_user_id, ghl_calendar_id)").eq("id", typeId).single();
  if (!ty) throw new CalendarSetupError("Session type not found.");
  const th = ty.therapists as { display_name: string; active: boolean; ghl_user_id: string | null; ghl_calendar_id: string | null };
  const fail = async (msg: string): Promise<never> => { await admin.from("therapist_session_types").update({ ghl_calendar_error: msg }).eq("id", typeId); throw new CalendarSetupError(msg); };
  const ok = async (patch: Record<string, unknown> = {}) => admin.from("therapist_session_types").update({ ...patch, ghl_calendar_error: null }).eq("id", typeId);

  if (ty.ghl_calendar_id && ty.ghl_calendar_auto) {
    if (!ghl) return fail("GoHighLevel is not connected. Connect it in Admin → Integrations.");
    const live = ty.active && th.active && ty.booking_mode === "self_serve";
    try {
      await ghl.updateCalendar(ty.ghl_calendar_id, live ? { slotDuration: ty.minutes, slotDurationUnit: "mins", name: calendarName(th.display_name, ty.name, ty.minutes), isActive: true } : { isActive: false });
    } catch (e) { return fail(explain(e)); }
    await ok();
    return { action: live ? "updated" : "disabled", calendarId: ty.ghl_calendar_id };
  }
  if (ty.ghl_calendar_id || ty.booking_mode !== "self_serve" || !ty.active) { await ok(); return { action: "none", calendarId: ty.ghl_calendar_id }; }
  // The Standard type uses the therapist's own calendar; nothing to create.
  if (th.ghl_calendar_id && ty.is_standard) { await ok(); return { action: "none", calendarId: null }; }
  if (!th.active) return fail(`${th.display_name} is inactive. Activate the therapist to create the GoHighLevel calendar.`);
  if (!th.ghl_user_id) return fail(`${th.display_name} isn't linked to a GoHighLevel user. Pick their GHL user in Admin → Therapists, then save.`);
  if (!ghl) return fail("GoHighLevel is not connected. Connect it in Admin → Integrations.");
  let base: Record<string, unknown> | null = null;
  if (th.ghl_calendar_id) { try { base = await ghl.getCalendar(th.ghl_calendar_id); } catch (e) { return fail(explain(e)); } }
  try {
    const cal = await ghl.createCalendar(buildCalendarPayload(base, { therapist: th.display_name, type: ty.name, minutes: ty.minutes, ghlUserId: th.ghl_user_id, slug: ty.slug }));
    await ok({ ghl_calendar_id: cal.id, ghl_calendar_auto: true });
    return { action: "created", calendarId: cal.id };
  } catch (e) { return fail(explain(e)); }
}
