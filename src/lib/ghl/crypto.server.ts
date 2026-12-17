/** AES-GCM encryption for the GHL token at rest. Key comes from GHL_TOKEN_ENCRYPTION_KEY. */
async function key() {
  const secret = process.env["GHL_TOKEN_ENCRYPTION_KEY"];
  if (!secret) throw new Error("Encryption key missing");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

export async function encryptToken(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(plain)));
  return `v1:${b64(iv)}:${b64(ct)}`;
}

export async function decryptToken(stored: string) {
  const [v, iv, ct] = stored.split(":");
  if (v !== "v1" || !iv || !ct) throw new Error("Bad token format");
  const out = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(iv, "base64") }, await key(), Buffer.from(ct, "base64"));
  return new TextDecoder().decode(out);
}
