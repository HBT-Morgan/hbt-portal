/**
 * GoHighLevel API v2 client. Pure: pass `fetch` to mock in tests.
 * Never logs the token or auth headers.
 */
export const GHL_BASE = "https://services.leadconnectorhq.com";
export const GHL_VERSION = "2021-07-28";

export type GhlCallLog = { type: string; status: "success" | "error"; httpStatus: number | null; error: string | null; durationMs: number };
export type GhlClientOptions = {
  token: string;
  locationId: string;
  fetch?: typeof fetch | undefined;
  onCall?: (log: GhlCallLog) => void | Promise<void>;
};

export class GhlError extends Error {
  constructor(message: string, public status: number | null) {
    super(message);
  }
}

export type GhlContact = { id: string; email?: string | null; firstName?: string | null; lastName?: string | null; phone?: string | null; tags?: string[] };
export type GhlCalendar = { id: string; name: string; teamMembers?: { userId: string }[] };
export type GhlUser = { id: string; name?: string; firstName?: string; lastName?: string; email?: string };

export function createGhlClient(opts: GhlClientOptions) {
  const doFetch = opts.fetch ?? fetch;

  async function call<T>(type: string, method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<T> {
    const url = new URL(GHL_BASE + path);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    const start = Date.now();
    let status: number | null = null;
    try {
      const res = await doFetch(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${opts.token}`,
          Version: GHL_VERSION,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : null,
      });
      status = res.status;
      const text = await res.text();
      const json = text ? (JSON.parse(text) as unknown) : {};
      if (!res.ok) {
        const msg = (json as { message?: string | string[] })?.message;
        throw new GhlError(Array.isArray(msg) ? msg.join("; ") : msg || `HTTP ${res.status}`, res.status);
      }
      await opts.onCall?.({ type, status: "success", httpStatus: status, error: null, durationMs: Date.now() - start });
      return json as T;
    } catch (e) {
      const err = e instanceof GhlError ? e : new GhlError(e instanceof Error ? e.message : "Request failed", status);
      await opts.onCall?.({ type, status: "error", httpStatus: err.status, error: err.message.slice(0, 500), durationMs: Date.now() - start });
      throw err;
    }
  }

  const loc = opts.locationId;
  return {
    getLocation: () => call<{ location: { id: string; name: string } }>("get_location", "GET", `/locations/${loc}`),
    listTags: () => call<{ tags: { id: string; name: string }[] }>("list_tags", "GET", `/locations/${loc}/tags`),
    listCustomFields: () => call<{ customFields: { id: string; name: string }[] }>("list_custom_fields", "GET", `/locations/${loc}/customFields`),
    createCustomField: async (name: string, dataType: "TEXT" | "MONETORY" | "DATE" | "NUMERICAL") =>
      (await call<{ customField: { id: string; name: string } }>("create_custom_field", "POST", `/locations/${loc}/customFields`, { name, dataType })).customField,
    updateContactCustomFields: (contactId: string, fields: { id: string; value: string | number }[]) =>
      call("update_contact", "PUT", `/contacts/${contactId}`, { customFields: fields.map((f) => ({ id: f.id, field_value: f.value })) }),
    listContacts: (limit = 1) => call<{ contacts: GhlContact[] }>("list_contacts", "GET", `/contacts/`, undefined, { locationId: loc, limit: String(limit) }),
    async findContactByEmail(email: string) {
      const r = await call<{ contact: GhlContact | null }>("search_contact", "GET", `/contacts/search/duplicate`, undefined, { locationId: loc, email });
      return r.contact ?? null;
    },
    async findContactByPhone(phone: string) {
      const r = await call<{ contact: GhlContact | null }>("search_contact_phone", "GET", `/contacts/search/duplicate`, undefined, { locationId: loc, number: phone });
      return r.contact ?? null;
    },
    updateContact: (contactId: string, c: { email?: string | null; firstName?: string | null; lastName?: string | null; phone?: string | null }) =>
      call("update_contact", "PUT", `/contacts/${contactId}`, {
        ...(c.email ? { email: c.email } : {}),
        ...(c.firstName ? { firstName: c.firstName } : {}),
        ...(c.lastName ? { lastName: c.lastName } : {}),
        ...(c.phone ? { phone: c.phone } : {}),
      }),
    deleteContact: (contactId: string) => call("delete_contact", "DELETE", `/contacts/${contactId}`),
    getContact: async (id: string) => (await call<{ contact: GhlContact }>("get_contact", "GET", `/contacts/${id}`)).contact,
    createContact: async (c: { email: string; firstName?: string | null; lastName?: string | null; phone?: string | null }) =>
      (await call<{ contact: GhlContact }>("create_contact", "POST", `/contacts/`, {
        locationId: loc,
        email: c.email,
        ...(c.firstName ? { firstName: c.firstName } : {}),
        ...(c.lastName ? { lastName: c.lastName } : {}),
        ...(c.phone ? { phone: c.phone } : {}),
        source: "HBT Portal",
      })).contact,
    addTags: (contactId: string, tags: string[]) => call("add_tags", "POST", `/contacts/${contactId}/tags`, { tags }),
    addContactNote: (contactId: string, body: string) => call("add_contact_note", "POST", `/contacts/${contactId}/notes`, { body }),
    removeTags: (contactId: string, tags: string[]) => call("remove_tags", "DELETE", `/contacts/${contactId}/tags`, { tags }),
    getCalendar: async (id: string) => (await call<{ calendar: Record<string, unknown> }>("get_calendar", "GET", `/calendars/${id}`)).calendar,
    createCalendar: async (body: Record<string, unknown>) => (await call<{ calendar: { id: string } }>("create_calendar", "POST", `/calendars/`, { locationId: loc, ...body })).calendar,
    updateCalendar: (id: string, body: Record<string, unknown>) => call("update_calendar", "PUT", `/calendars/${id}`, body),
    listCalendars: async () => (await call<{ calendars: GhlCalendar[] }>("list_calendars", "GET", `/calendars/`, undefined, { locationId: loc })).calendars ?? [],
    listUsers: async () => (await call<{ users: GhlUser[] }>("list_users", "GET", `/users/`, undefined, { locationId: loc })).users ?? [],
    getFreeSlots: (calendarId: string, start: Date, end: Date, timezone = "America/New_York") =>
      call<Record<string, { slots: string[] }>>("free_slots", "GET", `/calendars/${calendarId}/free-slots`, undefined, {
        startDate: String(start.getTime()),
        endDate: String(end.getTime()),
        timezone,
      }),
    createAppointment: (a: { calendarId: string; contactId: string; startTime: string; endTime?: string; assignedUserId?: string; title?: string }) =>
      call<{ id: string }>("create_appointment", "POST", `/calendars/events/appointments`, { locationId: loc, appointmentStatus: "confirmed", ...a }),
    updateAppointment: (id: string, patch: { startTime?: string; endTime?: string; assignedUserId?: string; appointmentStatus?: string; calendarId?: string }) =>
      call<{ id: string }>("update_appointment", "PUT", `/calendars/events/appointments/${id}`, patch),
    cancelAppointment: (id: string) =>
      call<{ id: string }>("cancel_appointment", "PUT", `/calendars/events/appointments/${id}`, { appointmentStatus: "cancelled" }),
  };
}
export type GhlClient = ReturnType<typeof createGhlClient>;

/** Fills `{course}`/`{collection}` placeholders in a tag template. */
export function renderTag(template: string, payload: Record<string, unknown>) {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(payload[k] ?? "")).trim();
}

/** Exponential backoff in seconds: 1m, 2m, 4m … capped at 6h. */
export function backoffSeconds(attempt: number) {
  return Math.min(60 * 2 ** Math.max(0, attempt - 1), 6 * 3600);
}
export const MAX_OUTBOX_ATTEMPTS = 8;

/** Normalizes GHL appointment payloads (native webhook, workflow webhook, or flat). Notes are never read. */
export type NormalizedAppointment = {
  appointmentId: string;
  calendarId: string | null;
  contactId: string | null;
  assignedUserId: string | null;
  email: string | null;
  startTime: string | null;
  endTime: string | null;
  status: "booked" | "confirmed" | "completed" | "no_show" | "cancelled";
  eventId: string | null;
  /** Meeting location (e.g. Zoom link) when GHL provides one as a URL. */
  meetingUrl: string | null;
};
export function normalizeAppointment(raw: Record<string, unknown>): NormalizedAppointment | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r: any = raw;
  // Native webhook: { appointment: {...} }. Workflow webhook: { calendar: { id: calendarId, appointmentId, ... } }.
  const workflow = !r.appointment && r.calendar && typeof r.calendar === "object";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const appt: any = r.appointment ?? r.calendar ?? {};
  const id = workflow ? appt.appointmentId : (appt.id ?? r.appointment_id ?? r.appointmentId);
  if (!id || typeof id !== "string") return null;
  const type = String(r.type ?? r.action ?? r.event ?? "").toLowerCase();
  const rawStatus = String(appt.appointmentStatus ?? appt.appoinmentStatus ?? appt.status ?? r.status ?? r.appointment_status ?? "").toLowerCase().replace(/[\s-]/g, "_");
  let status: NormalizedAppointment["status"] = "booked";
  if (type.includes("delete") || /cancel|invalid/.test(rawStatus)) status = "cancelled";
  else if (/no_?show/.test(rawStatus)) status = "no_show";
  else if (/showed|completed/.test(rawStatus)) status = "completed";
  else if (/confirmed/.test(rawStatus)) status = "confirmed";
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    appointmentId: id,
    calendarId: s(workflow ? appt.id : (appt.calendarId ?? r.calendar_id ?? r.calendarId)),
    contactId: s(appt.contactId ?? r.contact_id ?? r.contactId),
    assignedUserId: s(appt.assignedUserId ?? r.assigned_user_id ?? r.assignedUserId ?? r.user?.id),
    email: s(r.email ?? r.contact?.email)?.toLowerCase() ?? null,
    startTime: s(appt.startTime ?? r.start_time ?? r.startTime),
    endTime: s(appt.endTime ?? r.end_time ?? r.endTime),
    status,
    eventId: s(r.event_id ?? r.webhookId),
    meetingUrl: ((v) => (v && /^https:\/\//i.test(v) ? v : null))(s(appt.address ?? appt.meetingLocation ?? r.meeting_location ?? r.address)),
  };
}
