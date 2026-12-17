import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { HBT_ORG_SLUG } from "@/lib/hbt";
import { CLIENT_ACTIONS, logEvent } from "@/lib/security.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export { PASSWORD_MIN, WARN_BEFORE_MS, absoluteHoursFor, mfaRequired, idleMinutesFor, homeFor, type Access } from "./security-rules";
import { WARN_BEFORE_MS, type Access } from "./security-rules";
const SIGNED_IN_AT = "hbt-signed-in-at";

export async function loadAccess(uid: string): Promise<Access> {
  const { data: org } = await supabase.from("organizations").select("id").eq("slug", HBT_ORG_SLUG).maybeSingle();
  if (!org) return { isAdmin: false, isPartner: false, isMember: false };
  // Activates the caller's own pending, unexpired admin invite (no-op otherwise).
  await supabase.rpc("accept_admin_invite").then(() => undefined, () => undefined);
  // Own staff roles regardless of MFA level, so unverified staff are sent to two-step enrollment.
  // Privileged data itself requires a verified (aal2) session in the database.
  const [{ data: roles }, { data: m }] = await Promise.all([
    supabase.rpc("my_staff_roles"),
    supabase.from("org_members").select("role").eq("org_id", org.id).eq("user_id", uid).maybeSingle(),
  ]);
  const r = (roles ?? {}) as { admin?: boolean; partner?: boolean };
  return { isAdmin: !!r.admin, isPartner: !!r.partner, isMember: !!m };
}

export function markSignedInNow() { try { localStorage.setItem("hbt-last-active-at", String(Date.now())); localStorage.setItem(SIGNED_IN_AT, String(Date.now())); } catch { /* ignore */ } }

/** Returns "ok" | "enroll" | "verify". */
export async function mfaStatus(): Promise<"ok" | "enroll" | "verify"> {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel === "aal2") return "ok";
  if (data?.nextLevel === "aal2") return "verify";
  return "enroll";
}

export function useSecuritySettings() {
  return useQuery({
    queryKey: ["security-settings"],
    queryFn: async () => (await supabase.from("security_settings").select("idle_minutes_staff, idle_minutes_member, absolute_session_hours, staff_absolute_session_hours").maybeSingle()).data,
    staleTime: 10 * 60e3,
  });
}

/** Idle sign-out with a 2-minute warning, plus the absolute session limit. */
export function IdleGuard({ minutes, absoluteHours, onSignOut }: { minutes: number; absoluteHours: number; onSignOut: () => void }) {
  const last = useRef(Date.now());
  const [left, setLeft] = useState<number | null>(null);
  const log = useServerFn(logEvent);
  useEffect(() => {
    const IDLE_AT = "hbt-last-active-at";
    try { const saved = Number(localStorage.getItem(IDLE_AT)); if (saved > 0) last.current = saved; } catch { /* ignore */ }
    const bump = () => { if (left === null) { last.current = Date.now(); try { localStorage.setItem(IDLE_AT, String(last.current)); } catch { /* ignore */ } } };
    // Refresh preserves an existing MFA-verified session; it never upgrades aal1.
    let authenticatedAt: number | null = null;
    void supabase.auth.getSession().then(({ data }) => {
      const token = data.session?.access_token;
      if (!token) return;
      try {
        const encoded = token.split(".")[1];
        if (!encoded || absoluteHours <= 12) return;
        const payload = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")));
        const primary = (payload.amr ?? []).filter((a: { method: string; timestamp: number }) => a.method !== "totp" && a.method !== "mfa/totp");
        if (primary.length) authenticatedAt = Math.min(...primary.map((a: { timestamp: number }) => a.timestamp)) * 1000;
      } catch { /* server enforces staff lifetime independently */ }
    });
    const evs = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    try { if (!localStorage.getItem(SIGNED_IN_AT)) markSignedInNow(); } catch { /* ignore */ }
    const t = setInterval(() => {
      try { const shared = Number(localStorage.getItem(IDLE_AT)); if (shared > last.current) last.current = shared; } catch { /* ignore */ }
      const idle = Date.now() - last.current;
      const limit = minutes * 60e3;
      let started = Date.now();
      try { started = Number(localStorage.getItem(SIGNED_IN_AT) ?? Date.now()); } catch { /* ignore */ }
      if (Date.now() - (authenticatedAt ?? started) > absoluteHours * 3600e3 || idle >= limit) {
        log({ data: { action: "auth.idle_timeout" } }).catch(() => undefined).finally(onSignOut);
        clearInterval(t);
        return;
      }
      setLeft(limit - idle <= WARN_BEFORE_MS ? limit - idle : null);
    }, 1000);
    return () => { clearInterval(t); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, [minutes, absoluteHours, onSignOut, left, log]);
  return (
    <Dialog open={left !== null} onOpenChange={() => undefined}>
      <DialogContent className="max-w-sm [&>button.absolute]:hidden">
        <DialogHeader>
          <DialogTitle>Still there?</DialogTitle>
          <DialogDescription>For your privacy you'll be signed out in {Math.ceil((left ?? 0) / 1000)} seconds.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => { last.current = Date.now(); try { localStorage.setItem("hbt-last-active-at", String(last.current)); } catch { /* ignore */ } setLeft(null); }}>Stay signed in</Button>
          <Button variant="outline" onClick={onSignOut}>Sign out</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type ClientAction = { action: (typeof CLIENT_ACTIONS)[number]; recordType?: string | null; recordId?: string | null; rows?: number };
/** Fire-and-forget audit call for UI events (views, exports). */
export function useAudit() {
  const log = useServerFn(logEvent);
  return (d: ClientAction) => { log({ data: d }).catch(() => undefined); };
}
/** Logs a view once per mount / record. */
export function useAuditView(action: "view.client" | "view.client_list" | "view.session_list" | "view.payroll", recordType?: string, recordId?: string | null) {
  const audit = useAudit();
  useEffect(() => { audit({ action, recordType: recordType ?? null, recordId: recordId ?? null }); }, [action, recordType, recordId]); // eslint-disable-line react-hooks/exhaustive-deps
}
