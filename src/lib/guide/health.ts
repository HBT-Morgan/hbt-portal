/** Pure: is the Guide currently failing (last failure newer than last success, within 24 hours)? Shared by server and admin UI. */
export function guideFailing(s: { guide_failure_at?: string | null; guide_ok_at?: string | null }, now = Date.now()) {
  if (!s.guide_failure_at) return false;
  const f = Date.parse(s.guide_failure_at);
  if (now - f > 24 * 3600 * 1000) return false;
  return !s.guide_ok_at || Date.parse(s.guide_ok_at) < f;
}
