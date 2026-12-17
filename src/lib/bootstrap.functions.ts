import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Public: is the platform still unclaimed (no Super Admin yet)? */
export const platformNeedsSetup = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { count } = await supabaseAdmin.from("platform_admins").select("user_id", { count: "exact", head: true });
  return { needsSetup: (count ?? 0) === 0 };
});

/**
 * One-time platform setup. Public sign-up is disabled at the auth level; this is the
 * only self-registration path and it closes permanently once a Super Admin exists.
 */
export const bootstrapPlatformOwner = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ email: z.string().trim().email().max(255), password: z.string().min(12).max(72) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin.from("platform_admins").select("user_id", { count: "exact", head: true });
    if ((count ?? 0) > 0) throw new Error("Platform setup is already complete.");

    const email = data.email.toLowerCase();
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
    });
    if (error || !created.user) throw new Error(error?.message ?? "Could not create account");

    const { error: e2 } = await supabaseAdmin.from("platform_admins").insert({ user_id: created.user.id, bootstrap: true });
    if (e2) throw new Error(e2.message);
    await supabaseAdmin.from("profiles").upsert({ id: created.user.id, email });
    return { ok: true };
  });
