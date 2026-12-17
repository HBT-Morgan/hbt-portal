import { Link, useNavigate, useLocation, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { bootstrapPlatformOwner, platformNeedsSetup } from "@/lib/bootstrap.functions";
import { signInFailed, signInGate, signInSucceeded } from "@/lib/security.functions";
import { homeFor, loadAccess, markSignedInNow, mfaRequired, mfaStatus, PASSWORD_MIN } from "@/lib/security-client";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";
import { safeNext } from "@/lib/free-tools/catalog";
import { SiteFooter } from "./SiteFooter";

type Mode = "signin" | "signup" | "reset";
const GENERIC = "Email or password is incorrect.";

async function routeAfterSignIn(uid: string) {
  const a = await loadAccess(uid);
  if (mfaRequired(a) && (await mfaStatus()) !== "ok") return "/mfa" as const;
  if ((await mfaStatus()) === "verify") return "/mfa" as const;
  return homeFor(a);
}

export function SignIn() {
  const navigate = useNavigate();
  const router = useRouter();
  const search = useLocation({ select: l => l.search as Record<string, unknown> });
  const next = safeNext(search['next']);
  const sent = search['sent'] === "1";
  async function continueTo(uid: string) {
    const target = await routeAfterSignIn(uid);
    if (target !== "/mfa" && target !== "/therapist" && next) router.history.replace(next);
    else { if (next && target === "/mfa") sessionStorage.setItem("hbt-auth-next", next); await navigate({ to: target, replace: true }); }
  }
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [partner, setTherapist] = useState(false);
  const gate = useServerFn(signInGate);
  const failed = useServerFn(signInFailed);
  const succeeded = useServerFn(signInSucceeded);
  const bootstrap = useServerFn(bootstrapPlatformOwner);
  const needsSetupFn = useServerFn(platformNeedsSetup);
  const { data: setup } = useQuery({ queryKey: ["platform-setup"], queryFn: () => needsSetupFn() });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void continueTo(data.session.user.id);
    });
  }, [navigate, next]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        toast.success("Check your email for a link to set your password.");
        setMode("signin");
      } else if (mode === "signup") {
        await bootstrap({ data: { email, password } });
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Admin account created.");
        navigate({ to: "/admin" });
      } else {
        const { lockedSeconds } = await gate({ data: { email } });
        if (lockedSeconds > 0) throw new Error(`Too many attempts. Try again in ${Math.ceil(lockedSeconds / 60)} minute${lockedSeconds > 60 ? "s" : ""}.`);
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          const r = await failed({ data: { email } }).catch(() => ({ lockedSeconds: 0 }));
          throw new Error(r.lockedSeconds ? `${GENERIC} Too many attempts, try again in ${Math.ceil(r.lockedSeconds / 60)} minute${r.lockedSeconds > 60 ? "s" : ""}.` : GENERIC);
        }
        markSignedInNow();
        await succeeded().catch(() => undefined);
        await supabase.from("profiles").upsert({ id: data.user.id, email: data.user.email ?? email }, { onConflict: "id", ignoreDuplicates: true });
        await continueTo(data.user.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const titles: Record<Mode, string> = { signin: partner ? "Therapist sign in" : "Welcome back", signup: "Set up the first admin", reset: "Set your password" };

  return (
    <>
    <main className="flex min-h-[85vh] items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mx-auto h-16 max-w-60 object-contain" />
          <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-dark">{PORTAL_NAME}</p>
          <h1 className="mt-3 text-4xl">{titles[mode]}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {mode === "reset" ? "First time here or forgot your password? We'll email you a link." : partner ? "Secure sign-in for HBT therapists." : "Sign in to continue your healing journey."}
          </p>
        </div>
        {sent && <p role="status" className="mb-4 rounded-lg border bg-card p-4 text-sm">Check your email. We sent you a secure link to open it.</p>}
        <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {mode !== "reset" && (
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" required minLength={mode === "signup" ? PASSWORD_MIN : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          )}
          <Button type="submit" className="w-full" size="lg" disabled={busy}>
            {mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Send link"}
          </Button>
        </form>
        <div className="mt-4 flex flex-col items-center gap-2 text-sm text-muted-foreground">
          {mode === "signin" ? (
            <>
              <Link to="/signup" className="font-medium text-primary hover:underline">Create a free account</Link>
              <button className="hover:text-foreground" onClick={() => setMode("reset")}>First time here or forgot password?</button>
              <button className="hover:text-foreground" onClick={() => setTherapist(!partner)}>{partner ? "Member sign in" : "Therapist login"}</button>
              {setup?.needsSetup && <button className="hover:text-foreground" onClick={() => setMode("signup")}>First-time setup</button>}
            </>
          ) : (
            <button className="hover:text-foreground" onClick={() => setMode("signin")}>Back to sign in</button>
          )}
        </div>
      </div>
    </main>
    <SiteFooter signedIn={false} />
    </>
  );
}
