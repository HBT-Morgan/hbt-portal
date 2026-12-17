import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  orgId: z.string().uuid(),
  email: z.string().trim().email().max(255),
  firstName: z.string().trim().max(100).optional().nullable(),
  lastName: z.string().trim().max(100).optional().nullable(),
  role: z.enum(["client_admin", "member"]).default("member"),
  courseIds: z.array(z.string().uuid()).max(200).default([]),
});

/** Adds (or finds) a member in an org and grants the selected courses. Org admins / super admins only. */
export const addMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => schema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("is_org_admin", { _uid: context.userId, _org: data.orgId });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { upsertMember, setEnrollment } = await import("./members.server");
    const userId = await upsertMember(supabaseAdmin, data);
    for (const courseId of data.courseIds) {
      const { data: c } = await supabaseAdmin.from("courses").select("id").eq("id", courseId).eq("org_id", data.orgId).maybeSingle();
      if (c) await setEnrollment(supabaseAdmin, { orgId: data.orgId, courseId, userId, status: "active", source: "manual" });
    }
    return { userId };
  });
