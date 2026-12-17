import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { HBT_LOGO_URL } from "@/lib/hbt";
import { BookCallDialog } from "./BookCallDialog";
import { MendMark, useMendIcon } from "@/components/mend/MendMark";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, KeyRound, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const linkCls = "text-gold-light underline-offset-4 hover:underline";

/** Site-wide footer. `signedIn` hides portal links on the sign-in page. */
export function SiteFooter({ signedIn = true }: { signedIn?: boolean }) {
  const [call, setCall] = useState(false);
  return (
    <footer className="bg-navy-deep text-on-dark-muted">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <div className="inline-flex rounded-lg bg-background p-2"><img src={HBT_LOGO_URL} alt="Healing Broken Trust" className="h-12 max-w-48 object-contain" /></div>
          <p className="mt-4 max-w-xs text-sm">Helping couples and individuals heal after infidelity since 2011.</p>
          {signedIn && <SupportPhone />}
        </div>
        {signedIn && (
          <nav aria-label="Portal" className="text-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-on-dark">Portal</p>
            <ul className="mt-3 space-y-2">
              <li><Link to="/home" className={linkCls}>Home</Link></li>
              <li><Link to="/workshop" className={linkCls}>Workshop</Link></li>
              <li><Link to="/masterclass" className={linkCls}>MasterClass</Link></li>
              <li><Link to="/support-groups" className={linkCls}>Support Groups</Link></li>
              <li><Link to="/sessions" className={linkCls}>1 on 1 Sessions</Link></li>
              <li><Link to="/podcast" className={linkCls}>Podcast Library</Link></li>
              <li><Link to="/guides" className={linkCls}>Guides &amp; Tools</Link></li>
            </ul>
          </nav>
        )}
        <nav aria-label="Help" className="text-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-on-dark">Help</p>
          <ul className="mt-3 space-y-2">
            {signedIn && <li><Link to="/help" className={linkCls}>Get Help</Link></li>}
            {signedIn && <li><MendFooterLink /></li>}
            <li><button type="button" onClick={() => setCall(true)} className={linkCls}>Book a call</button></li>
          </ul>
        </nav>
        <nav aria-label="Legal" className="text-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-on-dark">Legal</p>
          <ul className="mt-3 space-y-2">
            <li><a href="https://healingbrokentrust.com/privacy-policy" target="_blank" rel="noopener noreferrer" className={linkCls}>Privacy Policy</a></li>
            <li><Link to="/security" className={linkCls}>Privacy &amp; Security</Link></li>
            <li><a href="https://healingbrokentrust.com/refund-policy" target="_blank" rel="noopener noreferrer" className={linkCls}>Terms of Service</a></li>
          </ul>
        </nav>
      </div>
      <TrustRow />
      <div className="border-t border-on-dark-subtle/20">
        <div className="mx-auto max-w-6xl space-y-1 px-6 py-5 text-xs text-on-dark-subtle">
          <p>Healing Guide is an AI guide, not a therapist. In crisis, call or text 988.</p>
          <p>© 2026 Healing Broken Trust. All rights reserved.</p>
        </div>
      </div>
      <BookCallDialog open={call} onOpenChange={setCall} />
    </footer>
  );
}

function MendFooterLink() {
  const icon = useMendIcon().data;
  return <button type="button" onClick={() => window.dispatchEvent(new Event("hbt:open-mend"))} className={`${linkCls} inline-flex items-center gap-2`}><MendMark variant="dark" customUrl={icon} className="h-4 w-4" /> Healing Guide</button>;
}

const TRUST = [
  { icon: Lock, label: "256-bit TLS encryption" },
  { icon: ShieldCheck, label: "Private & confidential" },
  { icon: UserCheck, label: "Role-based access & audit logging" },
  { icon: KeyRound, label: "Two-factor authentication" },
];

/** Truthful safeguards only. The HIPAA badge appears only when an admin turns it on (after BAAs are signed). */
function TrustRow() {
  const { data } = useQuery({
    queryKey: ["trust-settings"],
    queryFn: async () => ((await supabase.rpc("public_trust_settings")).data?.[0] ?? null) as { show_hipaa_badge: boolean; npp_url: string | null } | null,
    staleTime: 10 * 60e3,
  });
  return (
    <div className="border-t border-gold/30">
      <ul aria-label="Security safeguards" className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-8 gap-y-3 px-6 py-5">
        {TRUST.map((t) => <li key={t.label} className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-on-dark"><t.icon className="h-4 w-4 text-gold" strokeWidth={1.5} aria-hidden />{t.label}</li>)}
        {data?.show_hipaa_badge && <li className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-on-dark"><BadgeCheck className="h-4 w-4 text-gold" strokeWidth={1.5} aria-hidden />HIPAA-aligned safeguards</li>}
        <li><Link to="/security" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-light underline-offset-4 hover:underline">Privacy &amp; Security</Link></li>
        {data?.show_hipaa_badge && data.npp_url && <li><a href={data.npp_url} target="_blank" rel="noopener noreferrer" className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-light underline-offset-4 hover:underline">Notice of Privacy Practices</a></li>}
      </ul>
    </div>
  );
}

function SupportPhone() {
  const { data } = useQuery({
    queryKey: ["footer-support-phone"],
    queryFn: async () => (await supabase.from("support_contact").select("phone").limit(1).maybeSingle()).data?.phone?.trim() || null,
    staleTime: 10 * 60e3,
  });
  if (!data) return null;
  return <a href={`tel:${data.replace(/[^+\d]/g, "")}`} className="mt-2.5 block text-sm font-bold text-gold-light">{data}</a>;
}
