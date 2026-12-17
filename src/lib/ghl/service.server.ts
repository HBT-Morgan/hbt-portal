import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { HBT_ORG_SLUG } from "@/lib/hbt";
import { backoffSeconds, createGhlClient, MAX_OUTBOX_ATTEMPTS, renderTag, type GhlClient, type GhlContact, type NormalizedAppointment } from "./client.server";
import { decryptToken } from "./crypto.server";

type Admin = SupabaseClient<Database>;

export async function getHbtOrgId(admin: Admin) {
  const { data } = await admin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!data) throw new Error("HBT organization missing");
  return data.id;
}

export async function logIntegration(
  admin: Admin,
  row: { org_id: string; direction: "inbound" | "outbound"; type: string; email?: string | null; status: "success" | "error" | "skipped"; http_status?: number | null; error?: string | null; duration_ms?: number | null; outbox_id?: string | null },
) {
  await admin.from("integration_logs").insert({ ...row, error: row.error?.slice(0, 1000) ?? null });
}

/** Returns a logging GHL client, or null when GHL is not connected. */
export async function clientFor(admin: Admin, orgId: string, ctx: { email?: string | null | undefined; outboxId?: string | null; fetch?: typeof fetch | undefined } = {}): Promise<GhlClient | null> {
  const { data: conn } = await admin.from("ghl_connections").select("location_id, token_ciphertext").eq("org_id", orgId).maybeSingle();
  if (!conn?.token_ciphertext) return null;
  const token = await decryptToken(conn.token_ciphertext);
  return createGhlClient({
    token,
    locationId: conn.location_id,
    fetch: ctx.fetch,
    onCall: (l) =>
      logIntegration(admin, { org_id: orgId, direction: "outbound", type: l.type, email: ctx.email ?? null, status: l.status, http_status: l.httpStatus, error: l.error, duration_ms: l.durationMs, outbox_id: ctx.outboxId ?? null }),
  });
}

export type ContactDetails = { email: string; firstName?: string | null; lastName?: string | null; phone?: string | null };

/**
 * Creates or updates one GHL contact: a known contact id first, then match by email, then by phone,
 * otherwise create. Names and phone are written when present; email is only added to a contact
 * matched by phone when it has none, so another person's email is never replaced.
 */
export async function upsertGhlContact(ghl: GhlClient, c: ContactDetails, knownId?: string | null) {
  let contact: GhlContact | null = knownId ? { id: knownId } : null;
  let byPhone = false;
  if (!contact && c.email) contact = await ghl.findContactByEmail(c.email);
  if (!contact && c.phone) { contact = await ghl.findContactByPhone(c.phone); byPhone = !!contact; }
  if (!contact) return ghl.createContact(c);
  const email = byPhone && contact.email && contact.email.toLowerCase() !== c.email.toLowerCase() ? null : c.email;
  if (c.firstName || c.lastName || c.phone || (email && byPhone)) await ghl.updateContact(contact.id, { ...(byPhone ? { email } : {}), firstName: c.firstName ?? null, lastName: c.lastName ?? null, phone: c.phone ?? null });
  return contact;
}

/** Find-or-create the GHL contact for a member and store ghl_contact_id. `refresh` also pushes current name/phone. */
export async function ensureContact(admin: Admin, ghl: GhlClient, orgId: string, userId: string, opts: { refresh?: boolean } = {}) {
  const [{ data: m }, { data: p }] = await Promise.all([
    admin.from("org_members").select("id, ghl_contact_id").eq("org_id", orgId).eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("email, first_name, last_name, phone").eq("id", userId).maybeSingle(),
  ]);
  if (!m || !p) throw new Error("Member not found");
  if (m.ghl_contact_id && !opts.refresh) return m.ghl_contact_id;
  if (!p.email) throw new Error("Member has no email");
  const contact = await upsertGhlContact(ghl, { email: p.email, firstName: p.first_name, lastName: p.last_name, phone: p.phone }, m.ghl_contact_id);
  if (contact.id !== m.ghl_contact_id) await admin.from("org_members").update({ ghl_contact_id: contact.id }).eq("id", m.id);
  return contact.id;
}

/** Processes due outbox rows. Leaves rows pending (no attempt counted) when GHL is not connected. */
export async function processOutbox(admin: Admin, opts: { limit?: number; fetch?: typeof fetch | undefined; ids?: string[] | undefined } = {}) {
  const stats = { processed: 0, done: 0, retried: 0, dead: 0, notConnected: false };
  let q = admin.from("ghl_outbox").select("*").eq("status", "pending").lte("next_attempt_at", new Date().toISOString()).order("created_at").limit(opts.limit ?? 50);
  if (opts.ids) q = admin.from("ghl_outbox").select("*").in("id", opts.ids).in("status", ["pending", "dead"]);
  const { data: fetched } = await q;
  let rows = fetched ?? [];
  // With the real network, never send QA fixture rows to GHL (QA always injects a mocked fetch).
  if (!opts.fetch && !opts.ids && rows.length) {
    const uids = [...new Set(rows.map((r) => r.user_id).filter(Boolean))] as string[];
    const { data: qa } = uids.length ? await admin.from("profiles").select("id").in("id", uids).or("email.like.qa-%@hbt.example,email.like.agent-test+%@example.com") : { data: [] };
    const skip = new Set((qa ?? []).map((p) => p.id));
    rows = rows.filter((r) => !(r.user_id && skip.has(r.user_id)) && !(r.dedupe_key ?? "").startsWith("qa-") && !/^(qa-|agent-test\+)/.test(String(((r.payload ?? {}) as Record<string, unknown>)["email"] ?? "")));
  }
  const connected = new Map<string, boolean>();

  for (const row of rows) {
    if (row.event === "free_tools_delivery") {
      const { data: claimedDelivery } = await admin.from("ghl_outbox").update({ status: "processing" }).eq("id", row.id).in("status", ["pending", "dead"]).select("id").maybeSingle();
      if (!claimedDelivery) continue;
      try {
        const { deliverFreeTools } = await import("@/lib/free-tools/intake.server");
        await deliverFreeTools(admin, String((row.payload as Record<string, unknown>)["delivery_id"]), opts.fetch ? { fetch: opts.fetch, sendEmail: async () => undefined } : undefined);
        const result = await admin.from("ghl_outbox").update({ status: "done", processed_at: new Date().toISOString() }).eq("id", row.id);
        if (result.error) throw new Error("Delivery status update failed");
        stats.done++;
      } catch {
        await admin.from("ghl_outbox").update({ attempts: row.attempts + 1, status: row.attempts + 1 >= MAX_OUTBOX_ATTEMPTS ? "dead" : "pending", last_error: "Free Tools delivery failed", next_attempt_at: new Date(Date.now() + backoffSeconds(row.attempts + 1) * 1000).toISOString() }).eq("id", row.id);
        stats.retried++;
      }
      continue;
    }
    if (!connected.has(row.org_id)) {
      const { data: c } = await admin.from("ghl_connections").select("token_ciphertext").eq("org_id", row.org_id).maybeSingle();
      connected.set(row.org_id, !!c?.token_ciphertext);
    }
    if (!connected.get(row.org_id)) { stats.notConnected = true; continue; }

    // Claim the row so concurrent runners skip it.
    const { data: claimed } = await admin.from("ghl_outbox").update({ status: "processing" }).eq("id", row.id).in("status", ["pending", "dead"]).select("id").maybeSingle();
    if (!claimed) continue;
    stats.processed++;
    const { data: prof } = row.user_id ? await admin.from("profiles").select("email").eq("id", row.user_id).maybeSingle() : { data: null };
    try {
      const ghl = await clientFor(admin, row.org_id, { email: prof?.email, outboxId: row.id, fetch: opts.fetch });
      if (!ghl) throw new Error("Not connected");
      if (row.event === "website_lead_captured" && !row.user_id) {
        // Website widget lead: no portal account, find-or-create the contact by email.
        const payload = (row.payload ?? {}) as Record<string, unknown>;
        const email = String(payload["email"] ?? "").toLowerCase();
        if (!email) throw new Error("Lead event has no email");
        const contact = await upsertGhlContact(ghl, { email, firstName: (payload["first_name"] as string | null) ?? null, lastName: (payload["last_name"] as string | null) ?? null, phone: (payload["phone"] as string | null) ?? null });
        await ghl.addTags(contact.id, [String(payload["source_tag"] ?? "source: healing guide widget")]);
        const { data: map } = await admin.from("ghl_event_mappings").select("*").eq("org_id", row.org_id).eq("event", row.event).maybeSingle();
        if (map?.enabled) {
          const add = map.add_tags.map((t) => renderTag(t, payload)).filter(Boolean);
          if (add.length) await ghl.addTags(contact.id, add);
        }
        if (payload["visitor_id"]) await admin.from("guide_visitors").update({ ghl_contact_id: contact.id }).eq("id", String(payload["visitor_id"]));
      } else {
        if (!row.user_id) throw new Error("Event has no member");
        const contactId = await ensureContact(admin, ghl, row.org_id, row.user_id, { refresh: row.event === "contact_sync" });
        const sourceTag = ((row.payload ?? {}) as Record<string, unknown>)["source_tag"];
        if (row.event === "contact_sync" && typeof sourceTag === "string" && sourceTag) await ghl.addTags(contactId, [sourceTag]);
        if (row.event === "session_waitlist_joined") {
          const payload = row.payload as Record<string, unknown>;
          await ghl.addTags(contactId, ["sessions: waitlist"]);
          await ghl.addContactNote(contactId, `Joined waiting list for ${String(payload["therapist"])} on ${String(payload["date"])}`);
        } else if (row.event === "session_waitlist_removed") {
          const { count } = await admin.from("session_waitlist").select("id", {count:"exact",head:true}).eq("member_id",row.user_id).in("status",["waiting","notified"]);
          if (!count) await ghl.removeTags(contactId,["sessions: waitlist"]);
        } else if (row.event === "purchase_paid" || row.event === "purchase_refunded") {
          await syncPurchase(admin, ghl, row, contactId);
        } else if (row.event !== "contact_sync") {
          const { data: map } = await admin.from("ghl_event_mappings").select("*").eq("org_id", row.org_id).eq("event", row.event).maybeSingle();
          const payload = (row.payload ?? {}) as Record<string, unknown>;
          if (map?.enabled || (!map && row.event === "free_tool_claimed")) {
            const add = (map?.add_tags ?? ["{item_tag}"]).map((t) => renderTag(t, payload)).filter(Boolean);
            const remove = (map?.remove_tags ?? []).map((t) => renderTag(t, payload)).filter(Boolean);
            if (add.length) await ghl.addTags(contactId, add);
            if (remove.length) await ghl.removeTags(contactId, remove);
          }
        }
      }
      await admin.from("ghl_outbox").update({ status: "done", processed_at: new Date().toISOString(), last_error: null, attempts: row.attempts + 1 }).eq("id", row.id);
      stats.done++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const dead = attempts >= MAX_OUTBOX_ATTEMPTS;
      await admin.from("ghl_outbox").update({
        status: dead ? "dead" : "pending",
        attempts,
        last_error: (e instanceof Error ? e.message : "Failed").slice(0, 500),
        next_attempt_at: new Date(Date.now() + backoffSeconds(attempts) * 1000).toISOString(),
      }).eq("id", row.id);
      if (dead) stats.dead++; else stats.retried++;
    }
  }
  return stats;
}

export async function enqueue(admin: Admin, orgId: string, userId: string, event: string, payload: Record<string, unknown> = {}, dedupe: string | null = null) {
  await admin.rpc("enqueue_ghl_event", { _org: orgId, _user: userId, _event: event, _payload: payload as never, _dedupe: dedupe as never });
}

/** Queues a contact sync (create/update the GHL contact) unless an identical one is already pending. A source tag is added to the contact. */
export async function queueContactSync(admin: Admin, orgId: string, userId: string, sourceTag?: string) {
  const { data } = await admin.from("ghl_outbox").select("id, payload").eq("org_id", orgId).eq("user_id", userId).eq("event", "contact_sync").eq("status", "pending").limit(20);
  const same = (data ?? []).some((r) => (((r.payload ?? {}) as Record<string, unknown>)["source_tag"] ?? null) === (sourceTag ?? null));
  if (!same) await enqueue(admin, orgId, userId, "contact_sync", sourceTag ? { source_tag: sourceTag } : {});
}

/**
 * Grants or revokes a product entitlement. Idempotent: an unchanged status is a no-op, and
 * session credits are only added on a transition to active (or removed on a transition to revoked).
 */
/** Unit price for a purchase without an explicit price: pack price at/above the threshold, else list price. */
export async function derivedUnitPrice(admin: Admin, orgId: string, qty: number) {
  const { data } = await admin.from("session_pricing").select("list_price_cents, pack_price_cents, pack_threshold").eq("org_id", orgId).maybeSingle();
  const p = data ?? { list_price_cents: 49900, pack_price_cents: 47000, pack_threshold: 5 };
  return qty >= p.pack_threshold ? p.pack_price_cents : p.list_price_cents;
}

/** Therapist a program's credits are locked to (null = any therapist) and the unit price snapshotted on the lot. */
export async function creditTermsFor(admin: Admin, orgId: string, productId: string, qty: number, explicitUnit?: number | null) {
  const { data: prod } = await admin.from("products").select("session_credits_therapist_id").eq("id", productId).maybeSingle();
  const therapistId = prod?.session_credits_therapist_id ?? null;
  let unit = explicitUnit ?? null;
  if (unit == null && therapistId) unit = (await admin.from("therapists").select("session_price_cents").eq("id", therapistId).maybeSingle()).data?.session_price_cents ?? null;
  return { therapistId, unit: unit ?? (await derivedUnitPrice(admin, orgId, qty)) };
}

/** Typed session inclusions of a program (therapist + session type + quantity) → one lot per type at the type's price. */
export async function grantTypedInclusions(admin: Admin, a: { orgId: string; userId: string; productId: string; source: string; dedupe: string; isTest?: boolean }) {
  const { data: rows } = await admin.from("product_session_inclusions").select("session_type_id, quantity, therapist_session_types(price_cents)").eq("product_id", a.productId);
  let delta = 0;
  for (const r of (rows ?? []) as any[]) {
    const { data: lot, error } = await admin.rpc("grant_session_lot", { _org: a.orgId, _user: a.userId, _qty: r.quantity, _unit_cents: r.therapist_session_types?.price_cents ?? 0, _source: a.source, _product: a.productId, _dedupe: `${a.dedupe}:type:${r.session_type_id}`, _is_test: !!a.isTest, _session_type: r.session_type_id });
    if (error) throw new Error(error.message);
    if (lot) delta += r.quantity;
  }
  return delta;
}

/** Removes unused sessions of a program's typed inclusions (only lots that program granted). */
async function revokeTypedInclusions(admin: Admin, a: { orgId: string; userId: string; productId: string }) {
  const { data: lots } = await admin.from("session_credit_lots").select("id, quantity").eq("user_id", a.userId).eq("product_id", a.productId).not("session_type_id", "is", null);
  let removed = 0;
  for (const l of lots ?? []) {
    const { data: led } = await admin.from("session_credit_ledger").select("delta").eq("lot_id", l.id);
    const left = (led ?? []).reduce((x, y) => x + y.delta, 0);
    if (left > 0) { await admin.from("session_credit_ledger").insert({ org_id: a.orgId, user_id: a.userId, delta: -left, reason: "product_revoked", product_id: a.productId, lot_id: l.id }); removed += left; }
  }
  await admin.from("session_schedule_tasks").update({ status: "done", updated_at: new Date().toISOString() }).in("lot_id", (lots ?? []).map((l) => l.id)).eq("status", "open");
  return removed;
}

export async function applyProductAccess(
  admin: Admin,
  a: { orgId: string; userId: string; productId: string; productCredits: number; action: "grant_access" | "remove_access"; credits?: number | null | undefined; source: "ghl" | "manual" | "stripe"; eventId?: string | null | undefined; unitPriceCents?: number | null | undefined },
) {
  const status = a.action === "grant_access" ? "active" : "revoked";
  const { data: existing } = await admin.from("member_entitlements").select("id, status").eq("product_id", a.productId).eq("user_id", a.userId).maybeSingle();
  const changed = (existing?.status ?? null) !== status && !(status === "revoked" && !existing);
  if (!existing) {
    if (status === "active") {
      const { error } = await admin.from("member_entitlements").insert({ org_id: a.orgId, user_id: a.userId, product_id: a.productId, status, source: a.source });
      if (error) throw new Error(error.message);
    }
  } else if (changed) {
    const { error } = await admin.from("member_entitlements").update({ status, source: a.source, updated_at: new Date().toISOString() }).eq("id", existing.id);
    if (error) throw new Error(error.message);
  }

  const credits = a.credits ?? a.productCredits;
  let creditDelta = 0;
  if (credits > 0 && status === "active") {
    // Every purchase is its own credit lot (repeat purchases add more), deduped by event_id or a 10-minute window.
    const { therapistId, unit } = await creditTermsFor(admin, a.orgId, a.productId, credits, a.unitPriceCents);
    const dedupe = a.eventId ? `ghl:${a.eventId}` : `ghl:auto:${a.userId}:${a.productId}:${credits}:${unit}:${Math.floor(Date.now() / 600_000)}`;
    const { data: lot, error } = await admin.rpc("grant_session_lot", { _org: a.orgId, _user: a.userId, _qty: credits, _unit_cents: unit, _source: a.source, _product: a.productId, _dedupe: dedupe, _is_test: false, _therapist: therapistId as never });
    if (error) throw new Error(error.message);
    if (lot) creditDelta = credits;
  } else if (credits > 0 && changed) {
    const { data: removed, error } = await admin.rpc("consume_session_credits", { _org: a.orgId, _user: a.userId, _n: credits, _reason: "product_revoked", _product: a.productId });
    if (error) throw new Error(error.message);
    creditDelta = -(removed ?? 0);
  }
  if (status === "active") creditDelta += await grantTypedInclusions(admin, { orgId: a.orgId, userId: a.userId, productId: a.productId, source: a.source, dedupe: a.eventId ? `ghl:${a.eventId}` : `typed:${a.userId}:${a.productId}:${Math.floor(Date.now() / 600_000)}` });
  else if (changed) creditDelta -= await revokeTypedInclusions(admin, { orgId: a.orgId, userId: a.userId, productId: a.productId });
  const nested = await applyNestedPrograms(admin, a, status);
  return { changed, creditDelta: creditDelta + nested };
}

/**
 * "Includes everything in": granting a program also grants each nested program (recursively, cycle-safe),
 * recorded with granted_via = the program granted directly. Revoking only removes those nested grants,
 * never ones the member holds on their own.
 */
async function applyNestedPrograms(admin: Admin, a: { orgId: string; userId: string; productId: string; source: "ghl" | "manual" | "stripe"; eventId?: string | null | undefined }, status: "active" | "revoked") {
  const { data: edges } = await admin.from("product_includes").select("product_id, included_product_id").eq("org_id", a.orgId);
  const { resolveNested } = await import("@/lib/programs");
  const ids = resolveNested(a.productId, edges ?? []);
  if (!ids.length) return 0;
  const { data: kids } = await admin.from("products").select("id, session_credits").in("id", ids);
  let delta = 0;
  for (const kid of kids ?? []) {
    const { data: ent } = await admin.from("member_entitlements").select("id, status, granted_via").eq("product_id", kid.id).eq("user_id", a.userId).maybeSingle();
    if (status === "active") {
      if (ent?.status === "active") continue;
      if (ent) await admin.from("member_entitlements").update({ status: "active", source: a.source, granted_via: a.productId, updated_at: new Date().toISOString() }).eq("id", ent.id);
      else {
        const { error } = await admin.from("member_entitlements").insert({ org_id: a.orgId, user_id: a.userId, product_id: kid.id, status: "active", source: a.source, granted_via: a.productId });
        if (error) throw new Error(error.message);
      }
      if (kid.session_credits > 0) {
        const { therapistId, unit } = await creditTermsFor(admin, a.orgId, kid.id, kid.session_credits);
        const dedupe = a.eventId ? `ghl:${a.eventId}:nested:${kid.id}` : `nested:${a.userId}:${a.productId}:${kid.id}:${Math.floor(Date.now() / 600_000)}`;
        const { data: lot, error } = await admin.rpc("grant_session_lot", { _org: a.orgId, _user: a.userId, _qty: kid.session_credits, _unit_cents: unit, _source: a.source, _product: kid.id, _dedupe: dedupe, _is_test: false, _therapist: therapistId as never });
        if (error) throw new Error(error.message);
        if (lot) delta += kid.session_credits;
      }
      delta += await grantTypedInclusions(admin, { orgId: a.orgId, userId: a.userId, productId: kid.id, source: a.source, dedupe: a.eventId ? `ghl:${a.eventId}:nested:${kid.id}` : `nested:${a.userId}:${a.productId}:${kid.id}:${Math.floor(Date.now() / 600_000)}` });
    } else if (ent?.status === "active" && ent.granted_via === a.productId) {
      await admin.from("member_entitlements").update({ status: "revoked", source: a.source, updated_at: new Date().toISOString() }).eq("id", ent.id);
      if (kid.session_credits > 0) {
        const { data: removed } = await admin.rpc("consume_session_credits", { _org: a.orgId, _user: a.userId, _n: kid.session_credits, _reason: "product_revoked", _product: kid.id });
        delta -= removed ?? 0;
      }
      delta -= await revokeTypedInclusions(admin, { orgId: a.orgId, userId: a.userId, productId: kid.id });
    }
  }
  return delta;
}

/** Upserts the local sessions mirror from a GHL appointment. Stores scheduling metadata only. */
export async function upsertSession(admin: Admin, orgId: string, a: NormalizedAppointment) {
  const [therapist, type, member] = await Promise.all([
    a.assignedUserId || a.calendarId
      ? admin.from("therapists").select("id").eq("org_id", orgId).or([a.assignedUserId && `ghl_user_id.eq.${a.assignedUserId}`, a.calendarId && `ghl_calendar_id.eq.${a.calendarId}`].filter(Boolean).join(",")).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    a.calendarId ? admin.from("session_types").select("id, duration_minutes").eq("org_id", orgId).eq("ghl_calendar_id", a.calendarId).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    findMember(admin, orgId, a.contactId, a.email),
  ]);
  const { data: prev } = await admin.from("sessions").select("id, status, starts_at").eq("ghl_appointment_id", a.appointmentId).maybeSingle();
  if (prev && prev.status !== undefined && !a.startTime) a.startTime = prev.starts_at;
  if (!a.startTime) throw new Error("Missing start time");
  const start = new Date(a.startTime);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid start time");
  const end = a.endTime ? new Date(a.endTime) : type.data ? new Date(start.getTime() + type.data.duration_minutes * 60000) : null;

  const row = {
    org_id: orgId,
    ghl_appointment_id: a.appointmentId,
    member_user_id: member,
    ghl_contact_id: a.contactId,
    therapist_id: therapist.data?.id ?? null,
    session_type_id: type.data?.id ?? null,
    ghl_calendar_id: a.calendarId,
    starts_at: start.toISOString(),
    ends_at: end && !Number.isNaN(end.getTime()) ? end.toISOString() : null,
    status: a.status,
    source: "ghl",
    provider: "ghl",
    ...(a.meetingUrl ? { join_url: a.meetingUrl } : {}),
  };
  const { data, error } = await admin.from("sessions").upsert(row, { onConflict: "ghl_appointment_id" }).select("id").single();
  if (error) throw new Error(error.message);
  // Outbound session events are emitted by the sessions_ghl_events DB trigger.
  return { sessionId: data.id, memberMatched: !!member, created: !prev };
}

async function findMember(admin: Admin, orgId: string, contactId: string | null, email: string | null) {
  if (contactId) {
    const { data } = await admin.from("org_members").select("user_id").eq("org_id", orgId).eq("ghl_contact_id", contactId).limit(1).maybeSingle();
    if (data) return data.user_id;
  }
  if (email) {
    const { data: p } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
    if (p) {
      const { data } = await admin.from("org_members").select("user_id").eq("org_id", orgId).eq("user_id", p.id).maybeSingle();
      if (data) return data.user_id;
    }
  }
  return null;
}

const jres = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Shared inbound guard: size cap + rate limit + body parse. */
export async function readInbound(request: Request, admin: Admin, kind: string) {
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > 64 * 1024) return { error: jres({ ok: false, error: "Payload too large" }, 413) };
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { data: allowed } = await admin.rpc("hit_rate_limit", { _key: `${kind}:${ip}`, _limit: 120, _window_seconds: 60 });
  if (allowed === false) return { error: jres({ ok: false, error: "Too many requests" }, 429) };
  const text = await request.text();
  if (text.length > 64 * 1024) return { error: jres({ ok: false, error: "Payload too large" }, 413) };
  let raw: Record<string, unknown>;
  try {
    const ct = request.headers.get("content-type") ?? "";
    raw = ct.includes("application/x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(text)) : (JSON.parse(text) as Record<string, unknown>);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error();
  } catch {
    return { error: jres({ ok: false, error: "Invalid body" }, 400) };
  }
  return { raw };
}

/** Constant-time check of `x-webhook-secret` against the org's secret. */
export async function verifySecret(request: Request, admin: Admin, orgId: string) {
  const { timingSafeEqual, createHash } = await import("crypto");
  const secret = request.headers.get("x-webhook-secret") ?? new URL(request.url).searchParams.get("secret") ?? "";
  const { data: integ } = await admin.from("org_integrations").select("webhook_secret").eq("org_id", orgId).maybeSingle();
  const h = (v: string) => createHash("sha256").update(v).digest();
  if (!integ || !secret || !timingSafeEqual(h(secret), h(integ.webhook_secret))) {
    return jres({ ok: false, error: "Invalid secret" }, 401);
  }
  return null;
}

export { jres };

export const PURCHASE_DEFAULT_TAGS: Record<string, string> = { purchase_paid: "purchased: {product_identifier}", purchase_refunded: "refunded: {product_identifier}" };
const PURCHASE_FIELDS = [
  { key: "last_purchase_date", name: "Last Purchase Date", type: "DATE" },
  { key: "last_purchase_amount", name: "Last Purchase Amount", type: "MONETORY" },
  { key: "lifetime_value", name: "Lifetime Value", type: "MONETORY" },
] as const;

/** Tags (editable mapping, default purchased:/refunded:), contact note and purchase custom fields (created if missing). */
async function syncPurchase(admin: Admin, ghl: GhlClient, row: { org_id: string; user_id: string | null; event: string; payload: unknown }, contactId: string) {
  const payload = (row.payload ?? {}) as Record<string, unknown>;
  const { data: map } = await admin.from("ghl_event_mappings").select("*").eq("org_id", row.org_id).eq("event", row.event).maybeSingle();
  if (!map || map.enabled) {
    const add = (map?.add_tags?.length ? map.add_tags : [PURCHASE_DEFAULT_TAGS[row.event]!]).map((t) => renderTag(t, payload)).filter(Boolean);
    const remove = (map?.remove_tags ?? []).map((t) => renderTag(t, payload)).filter(Boolean);
    if (add.length) await ghl.addTags(contactId, add);
    if (remove.length) await ghl.removeTags(contactId, remove);
  }
  const amount = `$${(Number(payload["amount_cents"] ?? 0) / 100).toFixed(2)}`;
  await ghl.addContactNote(contactId, row.event === "purchase_paid"
    ? `Purchased ${String(payload["description"])}: ${amount} on ${String(payload["date"])} (Stripe ${String(payload["payment_intent"] ?? "")})`
    : `Refunded ${amount} for ${String(payload["description"])} on ${String(payload["date"])}`);
  const { data: rows } = await admin.from("purchases").select("amount_total, amount_refunded, paid_at, status").eq("org_id", row.org_id).eq("member_id", row.user_id!).in("status", ["paid", "partially_refunded", "refunded"]).order("paid_at", { ascending: false });
  const ltv = (rows ?? []).reduce((a, r) => a + r.amount_total - r.amount_refunded, 0);
  const last = rows?.[0];
  const existing = (await ghl.listCustomFields()).customFields ?? [];
  const ids: Record<string, string> = {};
  for (const f of PURCHASE_FIELDS) {
    const hit = existing.find((x) => x.name.toLowerCase() === f.name.toLowerCase());
    ids[f.key] = hit?.id ?? (await ghl.createCustomField(f.name, f.type)).id;
  }
  await ghl.updateContactCustomFields(contactId, [
    { id: ids["lifetime_value"]!, value: (ltv / 100).toFixed(2) },
    ...(last?.paid_at ? [{ id: ids["last_purchase_date"]!, value: last.paid_at.slice(0, 10) }, { id: ids["last_purchase_amount"]!, value: (last.amount_total / 100).toFixed(2) }] : []),
  ]);
}
