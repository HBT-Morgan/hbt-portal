import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";
import { createRecoveryCodes, logEvent, redeemRecoveryCode } from "@/lib/security.functions";
import { safeNext } from "@/lib/free-tools/catalog";
import { homeFor, loadAccess, mfaStatus } from "@/lib/security-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/mfa")({
  validateSearch: z.object({ optional: z.boolean().optional() }),
  head: () => ({
    meta: [
      { title: "Two-factor authentication | Healing Broken Trust Portal" },
      { name: "description", content: "Protect your account with an authenticator app." },
      { property: "og:title", content: "Two-factor authentication | Healing Broken Trust Portal" },
      { property: "og:description", content: "Protect your account with an authenticator app." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MfaPage,
});

type Step = "loading" | "enroll" | "verify" | "codes" | "recover";

function MfaPage() {
  const { user } = Route.useRouteContext();
  const { optional } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>("loading");
  const [factor, setFactor] = useState<{ id: string; qr?: string; secret?: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const makeCodes = useServerFn(createRecoveryCodes);
  const redeem = useServerFn(redeemRecoveryCode);
  const log = useServerFn(logEvent);

  async function start() {
    const s = await mfaStatus();
    if (s === "ok" && !optional) return finish();
    const { data } = await supabase.auth.mfa.listFactors();
    const verified = data?.totp?.find((f) => f.status === "verified");
    if (verified) { setFactor({ id: verified.id }); setStep(s === "ok" ? "codes" : "verify"); if (s === "ok") setCodes([]); return; }
    for (const f of data?.all ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data: en, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `HBT ${Date.now()}` });
    if (error) { toast.error(error.message); return; }
    setFactor({ id: en.id, qr: en.totp.qr_code, secret: en.totp.secret });
    setStep("enroll");
  }
  useEffect(() => { void start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function finish() {
    const a = await loadAccess(user.id);
    // Data fetched before verification was limited; reload it at the verified level.
    qc.removeQueries();
    const next = safeNext(sessionStorage.getItem("hbt-auth-next"));
    sessionStorage.removeItem("hbt-auth-next");
    if (next && (a.isAdmin || a.isMember)) router.history.replace(next);
    else navigate({ to: homeFor(a), replace: true });
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!factor) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
      if (error) throw new Error("That code didn't work. Check your app and try again.");
      setCode("");
      if (step === "enroll") {
        await log({ data: { action: "auth.mfa_enroll" } });
        const r = await makeCodes();
        setCodes(r.codes);
        setStep("codes");
      } else await finish();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally { setBusy(false); }
  }

  async function useRecovery(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await redeem({ data: { code } });
      setCode("");
      toast.success("Recovery code accepted. Set up your authenticator again.");
      await supabase.auth.refreshSession();
      await start();
    } catch (err) { toast.error(err instanceof Error ? err.message : "That code isn't valid."); }
    finally { setBusy(false); }
  }

  async function regenerate() {
    const r = await makeCodes();
    setCodes(r.codes);
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mx-auto h-14 object-contain" />
          <h1 className="mt-6 text-3xl">Two-factor authentication</h1>
        </div>
        <div className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          {step === "loading" && <p className="text-sm text-muted-foreground">Loading…</p>}
          {step === "enroll" && factor && (
            <>
              <p className="text-sm text-muted-foreground">{optional ? "Add a second step to your sign-in." : "Your role requires a second sign-in step."} Scan this code with an authenticator app (Google Authenticator, 1Password, Authy), then enter the 6-digit code.</p>
              {factor.qr && <img src={factor.qr} alt="Authenticator QR code" className="mx-auto h-44 w-44 rounded-lg bg-background p-2" />}
              <p className="break-all text-center text-xs text-muted-foreground">Or enter this key: <span className="font-mono">{factor.secret}</span></p>
            </>
          )}
          {step === "verify" && <p className="text-sm text-muted-foreground">Enter the 6-digit code from your authenticator app.</p>}
          {(step === "enroll" || step === "verify") && (
            <form onSubmit={verify} className="space-y-3">
              <Label htmlFor="otp">Code</Label>
              <Input id="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
              <Button className="w-full" disabled={busy}>Verify</Button>
              {step === "verify" && <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => { setCode(""); setStep("recover"); }}>Lost your device? Use a recovery code</button>}
            </form>
          )}
          {step === "recover" && (
            <form onSubmit={useRecovery} className="space-y-3">
              <Label htmlFor="rc">Recovery code</Label>
              <Input id="rc" autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value)} />
              <Button className="w-full" disabled={busy}>Use recovery code</Button>
              <button type="button" className="w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => setStep("verify")}>Back</button>
            </form>
          )}
          {step === "codes" && (
            <>
              {codes.length ? (
                <>
                  <p className="text-sm font-semibold">Save your recovery codes</p>
                  <p className="text-sm text-muted-foreground">Each code works once if you lose your device. They won't be shown again.</p>
                  <ul className="grid grid-cols-2 gap-2 rounded-lg bg-row-active p-3 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
                  <Button variant="outline" className="w-full" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy codes</Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">Two-factor authentication is on.</p>
                  <Button variant="outline" className="w-full" onClick={regenerate}>Create new recovery codes</Button>
                  {optional && <Button variant="ghost" className="w-full text-destructive" onClick={async () => { if (!factor) return; await supabase.auth.mfa.unenroll({ factorId: factor.id }); await log({ data: { action: "auth.mfa_unenroll" } }); toast.success("Two-factor authentication turned off"); navigate({ to: "/profile" }); }}>Turn off (members only)</Button>}
                </>
              )}
              <Button className="w-full" onClick={finish}>Continue</Button>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
