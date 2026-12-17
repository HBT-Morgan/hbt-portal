import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";
import { normalizeUsPhone, PHONE_PROMPT_MAX_SKIPS, PHONE_REQUIRED_MESSAGE } from "./phone";

async function ctx() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
  if (!org) throw new Error("Portal unavailable");
  return { admin: supabaseAdmin, orgId: org.id };
}

/** Saves the member's own name and phone, then queues a GHL contact update through the outbox. */
export const saveMyContactDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ first_name: z.string().trim().max(60).optional(), last_name: z.string().trim().max(60).optional(), phone: z.string().max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const phone = normalizeUsPhone(data.phone);
    if (!phone) throw new Error(PHONE_REQUIRED_MESSAGE);
    const { admin, orgId } = await ctx();
    const { data: before } = await admin.from("profiles").select("phone, first_name, last_name").eq("id", context.userId).maybeSingle();
    const patch = { phone, ...(data.first_name !== undefined ? { first_name: data.first_name || null } : {}), ...(data.last_name !== undefined ? { last_name: data.last_name || null } : {}), updated_at: new Date().toISOString() };
    const { error } = await admin.from("profiles").update(patch).eq("id", context.userId);
    if (error) throw new Error("Could not save your details");
    const changed = before?.phone !== phone || (data.first_name !== undefined && before?.first_name !== (data.first_name || null)) || (data.last_name !== undefined && before?.last_name !== (data.last_name || null));
    const { data: member } = await admin.from("org_members").select("id").eq("org_id", orgId).eq("user_id", context.userId).maybeSingle();
    if (changed && member) {
      const { queueContactSync } = await import("@/lib/ghl/service.server");
      await queueContactSync(admin, orgId, context.userId);
    }
    return { phone };
  });

/** "Not now" on the phone prompt. At most PHONE_PROMPT_MAX_SKIPS skips; after that the prompt can't be dismissed. */
export const skipPhonePrompt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { admin } = await ctx();
    const { data: p } = await admin.from("profiles").select("phone_prompt_skips").eq("id", context.userId).maybeSingle();
    const skips = p?.phone_prompt_skips ?? 0;
    if (skips >= PHONE_PROMPT_MAX_SKIPS) throw new Error("Please add your phone number to continue.");
    await admin.from("profiles").update({ phone_prompt_skips: skips + 1 }).eq("id", context.userId);
    return { skips: skips + 1 };
  });
