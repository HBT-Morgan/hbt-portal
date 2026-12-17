import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Admin = SupabaseClient<Database>;

export type MemberInput = {
  orgId: string;
  email: string;
  firstName?: string | null | undefined;
  lastName?: string | null | undefined;
  phone?: string | null | undefined;
  ghlContactId?: string | null | undefined;
  role?: "client_admin" | "member" | undefined;
};

/** Finds or creates the auth user + profile + org membership. Never duplicates a user. */
export async function upsertMember(admin: Admin, input: MemberInput) {
  const email = input.email.trim().toLowerCase();
  let userId: string | null = null;

  const { data: profile } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (profile) userId = profile.id;

  if (!userId) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { first_name: input.firstName, last_name: input.lastName },
    });
    if (data?.user) userId = data.user.id;
    else {
      // User exists in auth but has no profile yet: look them up.
      for (let page = 1; page <= 20 && !userId; page++) {
        const { data: list } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        const hit = list?.users.find((u) => u.email?.toLowerCase() === email);
        if (hit) userId = hit.id;
        if (!list || list.users.length < 1000) break;
      }
      if (!userId) throw new Error(error?.message ?? "Could not create user");
    }
  }

  const profilePatch: Database["public"]["Tables"]["profiles"]["Insert"] = { id: userId, email };
  if (input.firstName) profilePatch.first_name = input.firstName;
  if (input.lastName) profilePatch.last_name = input.lastName;
  if (input.phone) profilePatch.phone = input.phone;
  await admin.from("profiles").upsert(profilePatch, { onConflict: "id" });

  const { data: existing } = await admin
    .from("org_members")
    .select("id, role")
    .eq("org_id", input.orgId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!existing) {
    await admin.from("org_members").insert({
      org_id: input.orgId,
      user_id: userId,
      role: input.role ?? "member",
      ghl_contact_id: input.ghlContactId ?? null,
    });
    if (!input.ghlContactId) {
      const { queueContactSync } = await import("./ghl/service.server");
      await queueContactSync(admin, input.orgId, userId);
    }
  } else {
    const patch: { role?: "client_admin" | "member"; ghl_contact_id?: string } = {};
    if (input.role === "client_admin" && existing.role !== "client_admin") patch.role = "client_admin";
    if (input.ghlContactId) patch.ghl_contact_id = input.ghlContactId;
    if (Object.keys(patch).length) await admin.from("org_members").update(patch).eq("id", existing.id);
  }
  return userId;
}

export async function setEnrollment(
  admin: Admin,
  args: {
    orgId: string;
    courseId: string;
    userId: string;
    status: "active" | "revoked";
    source: "manual" | "ghl" | "migration" | "api";
  },
) {
  const { error } = await admin.from("course_enrollments").upsert(
    {
      org_id: args.orgId,
      course_id: args.courseId,
      user_id: args.userId,
      access_status: args.status,
      access_source: args.source,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "course_id,user_id" },
  );
  if (error) throw new Error(error.message);
}
