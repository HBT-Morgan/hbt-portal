/** Pure security rules shared by UI and QA. */
export const PASSWORD_MIN = 12;
export const WARN_BEFORE_MS = 2 * 60e3;

export type Access = { isAdmin: boolean; isPartner: boolean; isMember: boolean };

/** Pure: who must use MFA. Exported for QA. */
export const mfaRequired = (a: Access) => a.isAdmin || a.isPartner;
/** Pure: idle limit in minutes. Exported for QA. */
export const idleMinutesFor = (a: Access, s?: { idle_minutes_staff: number; idle_minutes_member: number } | null) =>
  mfaRequired(a) ? (s?.idle_minutes_staff ?? 1440) : (s?.idle_minutes_member ?? 30);
/** Pure: where a user lands after sign-in. Exported for QA. */
export const homeFor = (a: Access) => (a.isAdmin || a.isMember ? "/home" : a.isPartner ? "/therapist" : "/home");


/** Member lifetime remains separate from staff lifetime. */
export const absoluteHoursFor = (a: Access, s?: { absolute_session_hours: number; staff_absolute_session_hours: number } | null) =>
  mfaRequired(a) ? (s?.staff_absolute_session_hours ?? 168) : (s?.absolute_session_hours ?? 12);
