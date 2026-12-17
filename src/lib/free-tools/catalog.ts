export const PORTAL_ORIGIN = 'https://portal.healingbrokentrust.com';
export const FREE_TOOLS_ORIGINS = ['https://healingbrokentrust.com', 'https://www.healingbrokentrust.com', 'https://help.healingbrokentrust.com', 'https://heal.healingbrokentrust.com'];
export const RESOURCES = [
  { slug: 'apology-template', title: 'Template to Apologize Effectively' },
  { slug: 'affair-partner-letter', title: 'Ready-to-Send Letter to the Affair Partner' },
  { slug: '21-things', title: "21 Things the Unfaithful Partner Wants to Say (But Can't)" },
  { slug: 'first-steps', title: 'First Steps to Healing Broken Trust: The Missing Pieces Keeping You Stuck' },
  { slug: 'talking-to-children', title: 'First Steps to Protecting Your Kids From the Affair' },
] as const;
/** Old website forms may still send retired slugs; map them to the current slot. */
export const RESOURCE_SLUG_ALIASES: Record<string, string> = { 'starve-the-affair': 'first-steps' };
export const RESOURCE_SLUGS = RESOURCES.map(r => r.slug) as unknown as readonly [string, ...string[]];
export const QUIZZES = [
  { slug: 'emotional-affair-quiz', title: 'Is It an Emotional Affair?', outcomes: ['few-signs', 'some-signs', 'many-signs'] },
  { slug: 'communication-quiz', title: 'Stuck in a Communication Rut After the Affair?', outcomes: ['pursue-withdraw', 'withdraw-pursue', 'withdraw-withdraw', 'pursue-pursue'] },
] as const;
export type ResourceSlug = typeof RESOURCES[number]['slug'];
export type QuizSlug = typeof QUIZZES[number]['slug'];
export const RESOURCE_PATHS = ['/resources', ...RESOURCES.map(r => `/resources/${r.slug}`), ...QUIZZES.map(q => `/results/${q.slug}`)];
export function safeNext(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500 || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return;
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith('//') || /[\\\u0000-\u0020]/.test(decoded)) return;
    const u = new URL(value, PORTAL_ORIGIN);
    if (u.origin !== PORTAL_ORIGIN) return;
    return u.pathname + u.search + u.hash;
  } catch { return; }
}
export const authSearch = (s: Record<string, unknown>): { next?: string; sent?: string } => { const next = safeNext(s['next']); const sent = s['sent'] === '1' || s['sent'] === 1 ? '1' : undefined; return { ...(next ? { next } : {}), ...(sent ? { sent } : {}) }; };
export function resourceHead(title: string, description = 'Your private free resources from Healing Broken Trust.') {
  return { meta: [{ title: `${title} | Healing Broken Trust Portal` }, { name: 'description', content: description }, { property: 'og:title', content: `${title} | Healing Broken Trust Portal` }, { property: 'og:description', content: description }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }] };
}
export type ListItem = string | { title: string; text?: string };
export type ContentBlock = { id?: string; title?: string; subtitle?: string; text?: string; prompt?: string; model?: string; note?: string; list?: 'ol' | 'ul'; list_title?: string; items?: ListItem[]; text_after?: string; quoted?: string; kind?: 'disclaimer' | 'subject' | 'letter' | 'cta' };
const STRING_KEYS = ['id', 'title', 'subtitle', 'text', 'prompt', 'model', 'note', 'list', 'list_title', 'text_after', 'quoted', 'kind'] as const;
const validItem = (i: unknown) => typeof i === 'string' || (!!i && typeof i === 'object' && typeof (i as { title?: unknown }).title === 'string' && ['string', 'undefined'].includes(typeof (i as { text?: unknown }).text));
export function blocks(value: unknown): ContentBlock[] {
  if (!Array.isArray(value)) return [];
  return value.filter((b): b is ContentBlock => !!b && typeof b === 'object' && STRING_KEYS.every(k => b[k] === undefined || typeof b[k] === 'string') && (b.items === undefined || (Array.isArray(b.items) && b.items.every(validItem))));
}
/** Private draft key: explicit id keeps saved writing attached when sections are reordered. */
export const draftKey = (b: ContentBlock, i: number) => b.id ?? String(i);
