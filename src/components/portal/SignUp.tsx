import { normalizeUsPhone, PHONE_REQUIRED_MESSAGE } from "@/lib/phone";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { signupConfig, signupGate } from "@/lib/signup.functions";
import { PASSWORD_MIN } from "@/lib/security-client";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DISCOVERY_CALL_URL, HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";
import { SiteFooter } from "./SiteFooter";

type Prefill = { email?: string | undefined; first_name?: string | undefined; last_name?: string | undefined; next?: string | undefined };

function strength(p: string): { label: string; cls: string } {
  if (!p) return { label: "", cls: "" };
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  if (p.length < PASSWORD_MIN) return { label: `Too short, use at least ${PASSWORD_MIN} characters`, cls: "text-destructive" };
  if (p.length >= 16 && variety >= 3) return { label: "Strong password", cls: "text-primary" };
  if (variety >= 3) return { label: "Good password", cls: "text-primary" };
  return { label: "Weak: mix capitals, numbers and symbols", cls: "text-muted-foreground" };
}

function friendly(msg: string) {
  if (/weak|easy to guess|breach|compromised/i.test(msg)) return "That password is too easy to guess, please choose a stronger one.";
  if (/rate|too many/i.test(msg)) return "Too many attempts. Try again later.";
  return "Couldn't create the account, please try again.";
}

export function SignUp({ prefill }: { prefill: Prefill }) {
  const navigate = useNavigate();
  const [f, setF] = useState({ firstName: prefill.first_name ?? "", lastName: prefill.last_name ?? "", email: prefill.email ?? "", phone: "", password: "", honey: "" });
  const [agree, setAgree] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const config = useServerFn(signupConfig);
  const gate = useServerFn(signupGate);
  const { data: cfg } = useQuery({ queryKey: ["signup-config"], queryFn: () => config() });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/home", replace: true });
    });
  }, [navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!agree) { toast.error("Please agree to the Terms of Service and Privacy Policy."); return; }
    const phone = normalizeUsPhone(f.phone);
    if (!phone) { setPhoneError(PHONE_REQUIRED_MESSAGE); return; }
    setBusy(true);
    try {
      const g = await gate({ data: { email: f.email, phone, honeypot: f.honey } });
      if (g.disabled) { toast.error("Sign-up is by invitation right now."); return; }
      if (!f.honey) {
        const next = prefill.next && prefill.next.startsWith("/") && !prefill.next.startsWith("//") ? prefill.next : "";
        const emailRedirectTo = `${window.location.origin}/home?welcome=1${next ? `&next=${encodeURIComponent(next)}` : ""}`;
        const { data, error } = await supabase.auth.signUp({
          email: f.email,
          password: f.password,
          options: { emailRedirectTo, data: { first_name: f.firstName, last_name: f.lastName, phone } },
        });
        if (error) throw new Error(friendly(error.message));
        if (!data.user?.identities?.length) {
          // Existing account: send a set-password link instead; the message stays generic either way.
          await supabase.auth.resetPasswordForEmail(f.email, { redirectTo: `${window.location.origin}/reset-password` }).catch(() => undefined);
        }
      }
      setDone(true);
    } catch (err) {
      toast.error(friendly(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(false);
    }
  }

  const hint = strength(f.password);

  return (
    <>
      <main className="flex min-h-[85vh] items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center">
            <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mx-auto h-16 max-w-60 object-contain" />
            <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-dark">{PORTAL_NAME}</p>
            <h1 className="mt-3 text-4xl">Create your free account</h1>
            <p className="mt-2 text-sm text-muted-foreground">Get the Podcast Library, Healing Guide, Guides &amp; Tools and Free Resources, 5 templates and 2 quizzes, at no cost.</p>
          </div>
          {cfg && !cfg.allowed ? (
            <div className="space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
              <p className="font-semibold">Sign-up is by invitation</p>
              <p className="text-sm text-muted-foreground">Public sign-up is closed right now. Talk to the HBT team about getting access.</p>
              <Button asChild className="w-full" size="lg"><a href={DISCOVERY_CALL_URL} target="_blank" rel="noopener noreferrer">Speak with someone</a></Button>
            </div>
          ) : done ? (
            <div className="space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
              <p className="font-semibold">Check your inbox</p>
              <p className="text-sm text-muted-foreground">If this email is new to the portal, we've sent a link to confirm it. Open the link to finish setting up your account.</p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="firstName">First name</Label>
                  <Input id="firstName" autoComplete="given-name" required maxLength={60} value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Last name</Label>
                  <Input id="lastName" autoComplete="family-name" required maxLength={60} value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="email" required maxLength={255} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Mobile phone</Label>
                <Input id="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={20} placeholder="10-digit US number" aria-invalid={!!phoneError} aria-describedby="phone-error" value={f.phone} onChange={(e) => { setF({ ...f, phone: e.target.value }); setPhoneError(""); }} />
                {phoneError && <p id="phone-error" role="alert" className="text-xs text-destructive">{phoneError}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
                {hint.label && <p className={`text-xs ${hint.cls}`}>{hint.label}</p>}
              </div>
              {/* Honeypot: hidden from people, attractive to bots. */}
              <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={f.honey} onChange={(e) => setF({ ...f, honey: e.target.value })} />
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>
                  I agree to the{" "}
                  <a href="https://healingbrokentrust.com/refund-policy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">Terms of Service</a>
                  {" "}and{" "}
                  <a href="https://healingbrokentrust.com/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-foreground">Privacy Policy</a>
                </span>
              </label>
              <Button type="submit" className="w-full" size="lg" disabled={busy || !agree}>Create account</Button>
            </form>
          )}
          <div className="mt-4 flex flex-col items-center gap-2 text-sm text-muted-foreground">
            <Link to="/auth" className="hover:text-foreground">Already have an account? Sign in</Link>
          </div>
        </div>
      </main>
      <SiteFooter signedIn={false} />
    </>
  );
}
