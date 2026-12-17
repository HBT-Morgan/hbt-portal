import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

async function adminCtx(context: { supabase: any; userId: string }) {
  const { data: org } = await context.supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal not found");
  const { data: ok } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: org.id });
  if (!ok) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { orgId: org.id as string, admin: supabaseAdmin as any };
}
const audit = (admin: any, orgId: string, actor: string, action: string, id: string, meta: Record<string, unknown>) =>
  admin.from("audit_log").insert({ org_id: orgId, actor_id: actor, actor_role: "admin", action, record_type: "workshop", record_id: id, meta });

const cents = z.number().int().positive().max(10_000_000).nullable();
const httpsUrl = z.string().trim().url().startsWith("https://").max(500).nullable();
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);
const workshopInput = z.object({
  id: z.string().uuid().nullable(),
  title: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Identifier: lowercase letters, numbers and dashes"),
  audience: z.enum(["couples", "betrayed", "unfaithful", "all"]).nullable(),
  description_html: z.string().max(40_000).nullable(),
  formats: z.enum(["in_person", "virtual", "both"]),
  format: z.string().trim().max(80).nullable(),
  venue_name: z.string().trim().max(120).nullable(), venue_address: z.string().trim().max(240).nullable(),
  venue_map_url: httpsUrl, venue_hotel_url: httpsUrl,
  default_days: z.number().int().min(1).max(7), default_start_time: time, default_end_time: time, default_timezone: z.string().min(3).max(60),
  capacity_in_person: z.number().int().positive().max(10_000).nullable(), capacity_virtual: z.number().int().positive().max(10_000).nullable(),
  program_only: z.boolean(),
  price_full_cents: cents, installment_2_cents: cents, installment_3_cents: cents, installment_interval_days: z.number().int().min(1).max(365),
  prework_checklist: z.array(z.string().trim().min(1).max(300)).max(30),
  join_url: httpsUrl, cover_image_url: httpsUrl, published: z.boolean(),
});

export const saveWorkshop = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => workshopInput.parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { id, join_url, ...fields } = data;
    const description = data.description_html ? data.description_html.replace(/<(br|\/p|\/li|\/h[23])>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000) : null;
    Object.assign(fields, { description });
    if (fields.program_only) Object.assign(fields, { price_full_cents: null, installment_2_cents: null, installment_3_cents: null });
    const clash = await admin.from("program_events").select("id").eq("org_id", orgId).eq("slug", fields.slug).neq("id", id ?? "00000000-0000-0000-0000-000000000000").maybeSingle();
    if (clash.data) throw new Error("Another workshop already uses that identifier");
    let rowId = id;
    if (id) {
      const { data: ev } = await admin.from("program_events").select("kind").eq("id", id).eq("org_id", orgId).single();
      if (!ev || ev.kind === "support_group") throw new Error("Workshop not found");
      const { error } = await admin.from("program_events").update({ ...fields, join_url }).eq("id", id);
      if (error) throw new Error(error.message);
    } else {
      const { data: row, error } = await admin.from("program_events").insert({ ...fields, join_url, org_id: orgId, kind: "workshop", position: 999, schedule_text: null }).select("id").single();
      if (error) throw new Error(error.message);
      rowId = row.id;
    }
    await audit(admin, orgId, context.userId, id ? "workshop.update" : "workshop.create", rowId!, { slug: fields.slug, published: fields.published });
    return { id: rowId! };
  });

export const cancelWorkshopDate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ dateId: z.string().uuid(), notify: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: date } = await admin.from("event_dates").select("id, starts_on, status, event_id, program_events(title)").eq("id", data.dateId).eq("org_id", orgId).single();
    if (!date) throw new Error("Date not found");
    if (date.status !== "cancelled") {
      const { error } = await admin.from("event_dates").update({ status: "cancelled", cancelled_at: new Date().toISOString() }).eq("id", date.id);
      if (error) throw new Error(error.message);
    }
    const { data: regs } = await admin.from("event_registrations").update({ needs_follow_up: true, follow_up_note: "Date cancelled, choose a new date" }).eq("event_date_id", date.id).select("id, user_id");
    let emailed = 0;
    if (data.notify && regs?.length) {
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      const { data: profiles } = await admin.from("profiles").select("id, email, first_name").in("id", regs.map((r: any) => r.user_id));
      const nice = new Date(`${date.starts_on}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
      for (const p of profiles ?? []) {
        if (!p.email || /@hbt\.example$/.test(p.email)) continue; // QA fixtures never receive mail
        try { const r = await sendTemplateEmail("workshop-date-cancelled", p.email, { templateData: { name: p.first_name ?? "", workshop: (date as any).program_events?.title, date: nice }, idempotencyKey: `workshop-cancel-${date.id}-${p.id}` }); if (r.sent) emailed++; } catch (e) { console.error("workshop cancel email failed", e); }
      }
    }
    await audit(admin, orgId, context.userId, "workshop.date_cancel", date.id, { registrations: regs?.length ?? 0, emailed, notify: data.notify });
    return { registrations: regs?.length ?? 0, emailed };
  });

export const addWorkshopAttendee = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ dateId: z.string().uuid(), email: z.string().trim().toLowerCase().email().max(254), attendance: z.enum(["in_person", "virtual"]), confirmed: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: date } = await admin.from("event_dates").select("id, event_id, status").eq("id", data.dateId).eq("org_id", orgId).single();
    if (!date || date.status === "cancelled") throw new Error("Choose an active date");
    const { data: prof } = await admin.from("profiles").select("id").ilike("email", data.email).maybeSingle();
    const member = prof ? await admin.from("org_members").select("user_id").eq("org_id", orgId).eq("user_id", prof.id).maybeSingle() : { data: null };
    if (!member.data) throw new Error("No client with that email. Add them under Clients first.");
    const { data: existing } = await admin.from("event_registrations").select("id, event_date_id").eq("event_id", date.event_id).eq("user_id", prof.id).maybeSingle();
    if (existing) throw new Error("This client is already registered for this workshop. Use Move instead.");
    const now = new Date().toISOString();
    const { data: row, error } = await admin.from("event_registrations").insert({ org_id: orgId, event_id: date.event_id, user_id: prof.id, event_date_id: date.id, attendance: data.attendance, status: data.confirmed ? "confirmed" : "requested", confirmed_at: data.confirmed ? now : null, source: "admin" }).select("id").single();
    if (error) throw new Error(error.message);
    await audit(admin, orgId, context.userId, "workshop.attendee_add", row.id, { date_id: date.id, attendance: data.attendance });
    return { id: row.id };
  });

export const moveWorkshopAttendee = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ registrationId: z.string().uuid(), dateId: z.string().uuid(), attendance: z.enum(["in_person", "virtual"]).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: reg } = await admin.from("event_registrations").select("id, event_id, event_date_id, attendance").eq("id", data.registrationId).eq("org_id", orgId).single();
    if (!reg) throw new Error("Registration not found");
    const { data: date } = await admin.from("event_dates").select("id, event_id, status").eq("id", data.dateId).single();
    if (!date || date.event_id !== reg.event_id || date.status === "cancelled") throw new Error("Choose another active date of this workshop");
    const { error } = await admin.from("event_registrations").update({ event_date_id: date.id, attendance: data.attendance ?? reg.attendance, needs_follow_up: false, follow_up_note: null, attended: null, updated_at: new Date().toISOString() }).eq("id", reg.id);
    if (error) throw new Error(error.message);
    await audit(admin, orgId, context.userId, "workshop.attendee_move", reg.id, { from: reg.event_date_id, to: date.id });
    return { ok: true };
  });
