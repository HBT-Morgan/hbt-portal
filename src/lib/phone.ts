/** US 10-digit phone rules shared by every form and the server. */
export const PHONE_REQUIRED_MESSAGE = "Enter a 10-digit US phone number.";

/** Returns +1XXXXXXXXXX for a valid US number (10 digits, or 11 starting with 1), otherwise null. */
export function normalizeUsPhone(input: string | null | undefined): string | null {
  const digits = String(input ?? "").replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return `+1${ten}`;
}

/** (312) 555-0142 style display for a stored +1 number. */
export function formatUsPhone(e164: string | null | undefined) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 ?? "");
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (e164 ?? "");
}

/** The phone prompt can be skipped at most twice. */
export const PHONE_PROMPT_MAX_SKIPS = 2;
export function phonePromptState(p: { phone: string | null; phone_prompt_skips: number }) {
  if (normalizeUsPhone(p.phone)) return "none" as const;
  return p.phone_prompt_skips >= PHONE_PROMPT_MAX_SKIPS ? ("required" as const) : ("skippable" as const);
}
