/** QA helper: enroll a TOTP factor for a signed-in fixture client and verify it, giving an aal2 session. */
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

function base32(s: string) {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) bits += a.indexOf(ch).toString(2).padStart(5, "0");
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

export function totp(secret: string, t = Date.now()) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac("sha1", base32(secret)).update(buf).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function elevate(c: SupabaseClient<any>) {
  const { data: en, error } = await c.auth.mfa.enroll({ factorType: "totp", friendlyName: `qa-${Date.now()}` });
  if (error || !en) throw new Error(`MFA enroll failed: ${error?.message}`);
  const { error: vErr } = await c.auth.mfa.challengeAndVerify({ factorId: en.id, code: totp(en.totp.secret) });
  if (vErr) throw new Error(`MFA verify failed: ${vErr.message}`);
  return en.totp.secret;
}
