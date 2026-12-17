export type MendSafetyCategory = "suicide_self_harm" | "harm_to_others" | "domestic_violence" | "child_risk";

const patterns: Record<MendSafetyCategory, RegExp[]> = {
  suicide_self_harm: [/\b(kill myself|end my life|suicid(?:e|al)|hurt myself|self[- ]harm|don'?t want to live)\b/i],
  harm_to_others: [/\b(kill (?:him|her|them|someone)|hurt (?:him|her|them|someone)|harm (?:him|her|them|someone)|violent plan)\b/i],
  domestic_violence: [/\b(domestic violence|partner (?:hit|hits|hurt|hurts|threaten|threatens)|afraid of my (?:husband|wife|partner|spouse)|unsafe at home|being abused)\b/i],
  child_risk: [/\b(child (?:is )?(?:unsafe|abused|in danger|being hurt)|hurt (?:my|a) child|child abuse)\b/i],
};

export function classifyMendSafety(text: string): MendSafetyCategory | null {
  for (const [category, tests] of Object.entries(patterns) as [MendSafetyCategory, RegExp[]][]) {
    if (tests.some((test) => test.test(text))) return category;
  }
  return null;
}

export function mendSafetyResponse(category: MendSafetyCategory, supportEmail?: string | null) {
  const danger = category === "domestic_violence" || category === "child_risk";
  const opening = danger
    ? "I’m really glad you said something. Your immediate safety matters more than continuing this conversation."
    : "I’m really glad you told me. You deserve immediate, human support right now.";
  const contact = supportEmail ? ` You can also contact the HBT team at ${supportEmail}.` : " You can also reach the HBT team through the discovery-call page.";
  return `${opening}\n\nIf there is immediate danger, call **911** now. In the U.S., call or text **988** for the Suicide & Crisis Lifeline. For domestic violence support, call **1-800-799-7233** or visit the National Domestic Violence Hotline from a safe device.${contact}\n\nI can’t safely continue with normal guidance in this situation. Please reach out to one of these trained people now.`;
}

export const MEND_EMPTY_RESPONSE = "Healing Guide is still being set up with Healing Broken Trust materials. Please check back soon, or book a discovery call if you need support now.";
export const MEND_NO_MATCH_RESPONSE = "I don’t have Healing Broken Trust material that addresses that clearly enough yet, so I don’t want to guess. You can ask about a different part of the healing process, book a discovery call, or book a 1-on-1 session for personal support.";
export const MEND_IDENTIFIER_CAUTION = "Please don't share medical or identifying details about yourself or others.";
export const MEND_MASKING_NOTE = "Before a message reaches the AI service, obvious identifiers (email addresses, phone numbers and SSN-like numbers) are replaced with placeholders.";

/** Masks obvious identifiers before text leaves the portal. Best-effort, not a guarantee. */
export function maskIdentifiers(text: string) {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/g, "[id number]")
    .replace(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone]");
}
