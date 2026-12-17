import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { normalizeUsPhone, PHONE_REQUIRED_MESSAGE } from "./phone";

/** Public: whether self-serve sign-up is currently open (Admin → Security toggle). Exposes only the boolean. */
export const signupConfig = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { hbtOrgId } = await import("./security.server");
  const org = await hbtOrgId(supabaseAdmin);
  const { data: s } = await supabaseAdmin.from("security_settings").select("allow_public_signup").eq("org_id", org).maybeSingle();
  return { allowed: s?.allow_public_signup ?? true };
});

/** Public: pre-submit abuse gate for /signup. Bots that fill the honeypot get a fake pass; throttled attempts are audited. */
export const signupGate = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ email: z.string().trim().toLowerCase().email().max(255), phone: z.string().max(20).refine((v) => !!normalizeUsPhone(v), PHONE_REQUIRED_MESSAGE), honeypot: z.string().max(200).optional() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { requestMeta, audit, sha256 } = await import("./security.server");
    const { signupAllowed } = await import("./signup.server");
    const { ip } = await requestMeta();
    const gate = await signupAllowed(supabaseAdmin, { email: data.email, ip, honeypot: data.honeypot });
    if (gate.rate) {
      await audit(supabaseAdmin, { actorId: null, action: "auth.sign_up_throttled", recordType: "email_hash", recordId: (await sha256(data.email)).slice(0, 16) });
      throw new Error("Too many attempts. Try again later.");
    }
    if (gate.bot) return { allowed: true }; // pretend success; the client shows the generic inbox message
    return gate;
  });
