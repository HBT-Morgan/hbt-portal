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
  return { orgId: org.id as string, admin: supabaseAdmin };
}

async function audit(admin: any, orgId: string, actorId: string, action: string, recordId: string, meta: Record<string, unknown>) {
  await admin.from("audit_log").insert({ org_id: orgId, actor_id: actorId, actor_role: "admin", action, record_type: "program", record_id: recordId, meta });
}

const cents = z.number().int().positive().max(10_000_000).nullable();
const programInput = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Identifier: lowercase letters, numbers and dashes"),
  audience: z.enum(["couples", "individual", "both"]).nullable(),
  audience_label: z.string().trim().max(60).nullable(),
  description: z.string().trim().max(600).nullable(),
  included_overrides: z.array(z.string().trim().min(1).max(160)).max(20),
  price_cents: cents, compare_at_cents: cents, pay2_cents: cents, pay3_cents: cents,
  plan_interval_days: z.number().int().min(7).max(120),
  status: z.enum(["draft", "live", "hidden", "archived"]),
  most_chosen: z.boolean(),
  image_url: z.string().url().max(500).nullable(),
  cta_type: z.enum(["stripe", "discovery", "both"]),
  purchase_url: z.string().url().startsWith("https://").max(500).nullable(),
  includes_podcast: z.boolean(),
  includes_all_courses: z.boolean(),
  session_credits: z.number().int().min(0).max(100),
  session_credits_therapist_id: z.string().uuid().nullable().default(null),
  courses: z.array(z.string().uuid()).max(100),
  collections: z.array(z.string().uuid()).max(100),
  events: z.array(z.object({ event_id: z.string().uuid(), event_date_id: z.string().uuid().nullable(), attendance: z.enum(["either", "in_person", "virtual"]) })).max(100),
  includes: z.array(z.string().uuid()).max(50),
  typed_sessions: z.array(z.object({ session_type_id: z.string().uuid(), quantity: z.number().int().min(1).max(100) })).max(20).default([]),
  applyToExisting: z.boolean(),
});
export type ProgramInput = z.infer<typeof programInput>;

/** Create/edit a program and its inclusions. Optional "Apply to existing members" adds new nested programs and extra credits to current holders, never removes. */
export const saveProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => programInput.parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { wouldCycle } = await import("@/lib/programs");
    if (data.compare_at_cents && data.price_cents && data.compare_at_cents <= data.price_cents) throw new Error("Compare-at price must be higher than the price.");
    if ((data.pay2_cents || data.pay3_cents) && !data.price_cents) throw new Error("Set a price before adding payment plans.");
    const { data: dupe } = await admin.from("products").select("id").eq("org_id", orgId).eq("slug", data.slug).maybeSingle();
    if (dupe && dupe.id !== data.id) throw new Error("That identifier is already used by another program.");

    const prev = data.id ? (await admin.from("products").select("*").eq("id", data.id).eq("org_id", orgId).single()).data : null;
    if (data.id && !prev) throw new Error("Program not found");
    if (prev && prev.slug !== data.slug && ["betrayed-program", "couple-program", "unfaithful-program", "therapy-session"].includes(prev.slug)) throw new Error("This identifier is used by GoHighLevel and Stripe and can't be changed.");
    const { data: edges } = await admin.from("product_includes").select("product_id, included_product_id").eq("org_id", orgId);
    const others = (edges ?? []).filter((e) => e.product_id !== data.id);
    if (data.id) for (const c of data.includes) if (wouldCycle(data.id, c, others)) throw new Error("A program can't include itself, directly or through another program.");
    const prevIncludes = (edges ?? []).filter((e) => e.product_id === data.id).map((e) => e.included_product_id);

    if (data.most_chosen) await admin.from("products").update({ most_chosen: false }).eq("org_id", orgId).neq("id", data.id ?? "00000000-0000-0000-0000-000000000000");
    const row = {
      org_id: orgId, name: data.name, slug: data.slug, audience: data.audience, audience_label: data.audience_label || null, description: data.description || null,
      included_overrides: data.included_overrides.length ? data.included_overrides : null, price_cents: data.price_cents, compare_at_cents: data.compare_at_cents,
      pay2_cents: data.pay2_cents, pay3_cents: data.pay3_cents, plan_interval_days: data.plan_interval_days, status: data.status, most_chosen: data.most_chosen,
      image_url: data.image_url, cta_type: data.cta_type, purchase_url: data.purchase_url, includes_podcast: data.includes_podcast, includes_all_courses: data.includes_all_courses,
      session_credits: data.session_credits, session_credits_therapist_id: data.session_credits ? data.session_credits_therapist_id : null, updated_at: new Date().toISOString(),
    };
    let id = data.id;
    if (id) {
      const { error } = await admin.from("products").update(row).eq("id", id);
      if (error) throw new Error(error.message);
    } else {
      const { data: last } = await admin.from("products").select("position").eq("org_id", orgId).order("position", { ascending: false }).limit(1).maybeSingle();
      const { data: created, error } = await admin.from("products").insert({ ...row, position: (last?.position ?? 0) + 1 }).select("id").single();
      if (error || !created) throw new Error(error?.message ?? "Could not create program");
      id = created.id;
    }
    // Validate referenced ids belong to HBT (org triggers also enforce).
    const [cs, cols, evs, progs] = await Promise.all([
      data.courses.length ? admin.from("courses").select("id").eq("org_id", orgId).in("id", data.courses) : { data: [] },
      data.collections.length ? admin.from("download_collections").select("id").eq("org_id", orgId).in("id", data.collections) : { data: [] },
      data.events.length ? admin.from("program_events").select("id").eq("org_id", orgId).in("id", data.events.map((e) => e.event_id)) : { data: [] },
      data.includes.length ? admin.from("products").select("id").eq("org_id", orgId).in("id", data.includes) : { data: [] },
    ]);
    const okC = new Set((cs.data ?? []).map((x: any) => x.id)), okCol = new Set((cols.data ?? []).map((x: any) => x.id)), okE = new Set((evs.data ?? []).map((x: any) => x.id)), okP = new Set((progs.data ?? []).map((x: any) => x.id));
    await Promise.all([
      admin.from("product_courses").delete().eq("product_id", id!),
      admin.from("product_collections").delete().eq("product_id", id!),
      admin.from("product_events").delete().eq("product_id", id!),
      admin.from("product_includes").delete().eq("product_id", id!),
    ]);
    const ins = async (q: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await q; if (error) throw new Error(error.message); };
    const c2 = data.courses.filter((x) => okC.has(x)), col2 = data.collections.filter((x) => okCol.has(x)), e2 = data.events.filter((x) => okE.has(x.event_id)), p2 = data.includes.filter((x) => okP.has(x) && x !== id);
    if (c2.length) await ins(admin.from("product_courses").insert(c2.map((course_id) => ({ product_id: id!, course_id, org_id: orgId }))));
    if (col2.length) await ins(admin.from("product_collections").insert(col2.map((collection_id) => ({ product_id: id!, collection_id, org_id: orgId }))));
    if (e2.length) await ins(admin.from("product_events").insert(e2.map((e) => ({ product_id: id!, org_id: orgId, ...e }))));
    if (p2.length) await ins(admin.from("product_includes").insert(p2.map((included_product_id) => ({ product_id: id!, included_product_id, org_id: orgId }))));

    // Typed session inclusions (therapist + session type + quantity).
    const { data: prevTyped } = await admin.from("product_session_inclusions").select("session_type_id, quantity").eq("product_id", id!);
    const { data: okTypes } = data.typed_sessions.length ? await admin.from("therapist_session_types").select("id").eq("org_id", orgId).in("id", data.typed_sessions.map((x) => x.session_type_id)) : { data: [] as { id: string }[] };
    const typed = data.typed_sessions.filter((x) => (okTypes ?? []).some((t) => t.id === x.session_type_id));
    await admin.from("product_session_inclusions").delete().eq("product_id", id!);
    if (typed.length) await ins(admin.from("product_session_inclusions").insert(typed.map((x) => ({ org_id: orgId, product_id: id!, ...x }))));
    const typedExtra = typed.map((x) => ({ ...x, quantity: x.quantity - ((prevTyped ?? []).find((p) => p.session_type_id === x.session_type_id)?.quantity ?? 0) })).filter((x) => x.quantity > 0);

    let applied = 0;
    const addedNested = p2.filter((x) => !prevIncludes.includes(x));
    const extraCredits = Math.max(0, data.session_credits - (prev?.session_credits ?? 0));
    if (prev && data.applyToExisting && (addedNested.length || extraCredits || typedExtra.length)) {
      const svc = await import("@/lib/ghl/service.server");
      const { data: holders } = await admin.from("member_entitlements").select("user_id, source").eq("product_id", id!).eq("status", "active");
      const stamp = Date.now();
      for (const h of holders ?? []) {
        for (const childId of addedNested) {
          const { data: child } = await admin.from("products").select("id, session_credits").eq("id", childId).single();
          const { data: own } = await admin.from("member_entitlements").select("status").eq("product_id", childId).eq("user_id", h.user_id).maybeSingle();
          if (own?.status === "active" || !child) continue;
          await svc.applyProductAccess(admin, { orgId, userId: h.user_id, productId: childId, productCredits: child.session_credits, action: "grant_access", source: "manual", eventId: `apply:${id}:${childId}:${h.user_id}:${stamp}` });
          await admin.from("member_entitlements").update({ granted_via: id! }).eq("product_id", childId).eq("user_id", h.user_id);
        }
        if (extraCredits) {
          const { therapistId, unit } = await svc.creditTermsFor(admin, orgId, id!, extraCredits);
          await admin.rpc("grant_session_lot", { _org: orgId, _user: h.user_id, _qty: extraCredits, _unit_cents: unit, _source: "manual", _product: id!, _dedupe: `apply:${id}:${h.user_id}:${stamp}`, _therapist: therapistId as never, _is_test: false });
        }
        for (const x of typedExtra) {
          const { data: st } = await admin.from("therapist_session_types").select("price_cents").eq("id", x.session_type_id).single();
          await admin.rpc("grant_session_lot", { _org: orgId, _user: h.user_id, _qty: x.quantity, _unit_cents: st?.price_cents ?? 0, _source: "manual", _product: id!, _dedupe: `apply:${id}:${h.user_id}:${stamp}:type:${x.session_type_id}`, _is_test: false, _session_type: x.session_type_id });
        }
        applied++;
      }
    }
    await audit(admin, orgId, context.userId, prev ? "program.edit" : "program.create", id!, {
      slug: data.slug, status: data.status, price_cents: data.price_cents, courses: c2.length, groups_workshops: e2.length, collections: col2.length, nested: p2.length, credits: data.session_credits,
      ...(prev ? { from_status: prev.status, from_price_cents: prev.price_cents, applied_to_members: applied } : {}),
    });
    return { id: id!, applied };
  });

/** Grant or revoke a program for one member through the same path as GHL and Stripe. */
export const setProgramAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ programId: z.string().uuid(), userId: z.string().uuid().optional(), email: z.string().trim().email().max(255).optional(), action: z.enum(["grant_access", "remove_access"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: p } = await admin.from("products").select("id, slug, session_credits, status").eq("id", data.programId).eq("org_id", orgId).single();
    if (!p) throw new Error("Program not found");
    let userId = data.userId;
    if (!userId && data.email) {
      const { data: prof } = await admin.from("profiles").select("id").ilike("email", data.email).maybeSingle();
      if (prof) { const { data: m } = await admin.from("org_members").select("user_id").eq("org_id", orgId).eq("user_id", prof.id).maybeSingle(); userId = m?.user_id; }
      if (!userId) throw new Error("No client with that email. Add them in Clients first.");
    }
    if (!userId) throw new Error("Choose a client");
    if (data.action === "grant_access" && p.status === "archived") throw new Error("Archived programs can't be granted.");
    const { applyProductAccess } = await import("@/lib/ghl/service.server");
    const r = await applyProductAccess(admin, { orgId, userId, productId: p.id, productCredits: p.session_credits, action: data.action, source: "manual" });
    await audit(admin, orgId, context.userId, data.action === "grant_access" ? "program.grant" : "program.revoke", p.id, { slug: p.slug, member_id: userId, credits_delta: r.creditDelta });
    return r;
  });

export const listProgramHolders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ programId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: ents } = await admin.from("member_entitlements").select("user_id, source, status, granted_via, updated_at").eq("org_id", orgId).eq("product_id", data.programId).order("updated_at", { ascending: false });
    const ids = (ents ?? []).map((e) => e.user_id);
    const { data: profs } = ids.length ? await admin.from("profiles").select("id, email, first_name, last_name").in("id", ids) : { data: [] };
    return (ents ?? []).map((e) => {
      const pr = (profs ?? []).find((x: any) => x.id === e.user_id) as any;
      return { userId: e.user_id, name: [pr?.first_name, pr?.last_name].filter(Boolean).join(" ") || null, email: pr?.email ?? null, source: e.source as string, status: e.status as string, viaProgram: e.granted_via, updatedAt: e.updated_at };
    });
  });

/** Counts of active holders for every program (admin list). */
export const programHolderCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data } = await admin.from("member_entitlements").select("product_id").eq("org_id", orgId).eq("status", "active");
    const out: Record<string, number> = {};
    for (const r of data ?? []) out[r.product_id] = (out[r.product_id] ?? 0) + 1;
    return out;
  });

export const reorderPrograms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    await Promise.all(data.ids.map((id, i) => admin.from("products").update({ position: i }).eq("id", id).eq("org_id", orgId)));
    return { ok: true };
  });

export const duplicateProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: p } = await admin.from("products").select("*").eq("id", data.id).eq("org_id", orgId).single();
    if (!p) throw new Error("Program not found");
    let slug = `${p.slug}-copy`;
    for (let n = 2; (await admin.from("products").select("id").eq("org_id", orgId).eq("slug", slug).maybeSingle()).data; n++) slug = `${p.slug}-copy-${n}`;
    const { id: _id, created_at: _c, updated_at: _u, ...rest } = p;
    const { data: copy, error } = await admin.from("products").insert({ ...rest, slug, name: `${p.name} (copy)`, status: "draft", most_chosen: false, position: p.position + 1 }).select("id").single();
    if (error || !copy) throw new Error(error?.message ?? "Could not duplicate");
    const [pc, pcol, pev, pin] = await Promise.all([
      admin.from("product_courses").select("course_id").eq("product_id", p.id),
      admin.from("product_collections").select("collection_id").eq("product_id", p.id),
      admin.from("product_events").select("event_id, event_date_id, attendance").eq("product_id", p.id),
      admin.from("product_includes").select("included_product_id").eq("product_id", p.id),
    ]);
    if (pc.data?.length) await admin.from("product_courses").insert(pc.data.map((r) => ({ ...r, product_id: copy.id, org_id: orgId })));
    if (pcol.data?.length) await admin.from("product_collections").insert(pcol.data.map((r) => ({ ...r, product_id: copy.id, org_id: orgId })));
    if (pev.data?.length) await admin.from("product_events").insert(pev.data.map((r) => ({ ...r, product_id: copy.id, org_id: orgId })));
    if (pin.data?.length) await admin.from("product_includes").insert(pin.data.map((r) => ({ ...r, product_id: copy.id, org_id: orgId })));
    await audit(admin, orgId, context.userId, "program.create", copy.id, { slug, duplicated_from: p.slug });
    return { id: copy.id };
  });

/** Archive always; delete only when nobody has ever held it. */
export const archiveProgram = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), mode: z.enum(["archive", "restore", "delete"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { orgId, admin } = await adminCtx(context);
    const { data: p } = await admin.from("products").select("id, slug").eq("id", data.id).eq("org_id", orgId).single();
    if (!p) throw new Error("Program not found");
    if (data.mode === "delete") {
      if (p.slug === "therapy-session") throw new Error("The session-credit product is used by checkout and can't be deleted.");
      const { count } = await admin.from("member_entitlements").select("id", { count: "exact", head: true }).eq("product_id", p.id);
      if (count) throw new Error("Someone holds or has held this program, so it can only be archived.");
      const { error } = await admin.from("products").delete().eq("id", p.id);
      if (error) throw new Error(error.message);
    } else {
      await admin.from("products").update({ status: data.mode === "archive" ? "archived" : "draft", most_chosen: false, updated_at: new Date().toISOString() }).eq("id", p.id);
    }
    await audit(admin, orgId, context.userId, `program.${data.mode}`, p.id, { slug: p.slug });
    return { ok: true };
  });
