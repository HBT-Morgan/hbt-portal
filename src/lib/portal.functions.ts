import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HBT_ORG_SLUG } from "@/lib/hbt";

/**
 * Called once per session after sign-in. Queues GHL contact sync and the one-time
 * `portal_account_activated` event. Never blocks sign-in: failures are swallowed.
 */
export const portalSignedIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const svc = await import("@/lib/ghl/service.server");
      const { data: org } = await supabaseAdmin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single();
      if (!org) return { ok: false };
      const { data: m } = await supabaseAdmin.from("org_members").select("ghl_contact_id").eq("org_id", org.id).eq("user_id", context.userId).maybeSingle();
      await supabaseAdmin.rpc("mend_retention_cleanup").then(() => undefined, () => undefined);
      if (!m) {
        // Self-serve sign-up: first portal visit after email confirmation creates the free membership.
        const { ensureSelfServeMember } = await import("./signup.server");
        await ensureSelfServeMember(supabaseAdmin, org.id, context.userId);
      } else if (!m.ghl_contact_id) await svc.queueContactSync(supabaseAdmin, org.id, context.userId);
      // Contact/consent changes from public intake apply only after this account has actually signed in.
      const { data: consent } = await supabaseAdmin.from("free_tools_consents").select("phone,sms_optin,sms_optin_at,page_url").eq("user_id",context.userId).order("created_at",{ascending:false}).limit(1).maybeSingle();
      if (consent) await supabaseAdmin.from("profiles").update({ ...(consent.phone ? {phone:consent.phone} : {}), sms_optin:consent.sms_optin, sms_optin_at:consent.sms_optin_at, sms_consent_page_url:consent.page_url }).eq("id",context.userId);
      await svc.enqueue(supabaseAdmin, org.id, context.userId, "portal_account_activated", {}, `activated:${context.userId}`);
      return { ok: true };
    } catch (e) {
      console.error("portalSignedIn", e);
      return { ok: false };
    }
  });
