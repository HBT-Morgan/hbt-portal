import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { HBT_ORG_SLUG } from "@/lib/hbt";

/** Only a verified account email can claim matching website history. Never accept an email from caller input. */
export async function linkWebsiteHistory(admin: SupabaseClient<Database>, userId: string) {
  const [{ data: auth }, { data: org }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).single(),
  ]);
  const email = auth.user?.email?.toLowerCase();
  if (!org || !email || !auth.user?.email_confirmed_at) return;
  await admin.from("guide_visitors").update({ member_user_id: userId }).eq("org_id", org.id).eq("email", email).is("member_user_id", null);
}