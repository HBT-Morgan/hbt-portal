import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { PartnerContext, type PartnerCtx } from "@/components/partner/partner-context";
import { useServerFn } from "@tanstack/react-start";
import { LogOut, Shield, Home, CalendarClock, History, CalendarCog, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { HBT_LOGO_URL, PORTAL_NAME } from "@/lib/hbt";
import { logEvent } from "@/lib/security.functions";
import { IdleGuard, absoluteHoursFor, idleMinutesFor, loadAccess, mfaStatus, useSecuritySettings } from "@/lib/security-client";
import { SiteFooter } from "@/components/portal/SiteFooter";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export const Route = createFileRoute("/_authenticated/therapist")({
  head: () => ({
    meta: [
      { title: "Therapist portal | Healing Broken Trust" },
      { name: "description", content: "Your HBT sessions, availability and payouts." },
      { property: "og:title", content: "Therapist portal | Healing Broken Trust" },
      { property: "og:description", content: "Your HBT sessions, availability and payouts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PartnerLayout,
});

const Ctx = PartnerContext;

const nav = [
  { to: "/therapist", label: "Upcoming", exact: true },
  { to: "/therapist/past", label: "Past sessions" },
  { to: "/therapist/availability", label: "Availability" },
  { to: "/therapist/payouts", label: "Payouts" },
] as const;
const icons = { "/therapist": CalendarClock, "/therapist/past": History, "/therapist/availability": CalendarCog, "/therapist/payouts": Wallet } as const;

function PartnerLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const log = useServerFn(logEvent);
  const sec = useSecuritySettings().data;
  const { data, isLoading } = useQuery({
    queryKey: ["partner-ctx", user.id],
    queryFn: async () => {
      const a = await loadAccess(user.id);
      const mfa = await mfaStatus();
      const { data: t } = await supabase.from("therapists").select("id, display_name, timezone").eq("user_id", user.id).eq("active", true).maybeSingle();
      return { a, mfa, t };
    },
  });
  useEffect(() => { if (data && data.mfa !== "ok") navigate({ to: "/mfa", replace: true }); }, [data, navigate]);

  async function signOut() {
    await log({ data: { action: "auth.sign_out" } }).catch(() => undefined);
    await qc.cancelQueries(); qc.clear();
    await supabase.auth.signOut();
    try { localStorage.removeItem("hbt-signed-in-at"); } catch { /* ignore */ }
    navigate({ to: "/", replace: true });
  }

  if (isLoading || !data || data.mfa !== "ok") return <div className="p-10 text-muted-foreground">Loading…</div>;
  if (!data.t)
    return (
      <div className="mx-auto max-w-md p-16 text-center">
        <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mx-auto h-14 object-contain" />
        <h1 className="mt-8 text-3xl">Therapist access isn't set up</h1>
        <p className="mt-3 text-muted-foreground">This area is for HBT therapists. Contact the HBT team if you think this is a mistake.</p>
        <div className="mt-6 flex justify-center gap-2">
          {(data.a.isMember || data.a.isAdmin) && <Button asChild><Link to="/home">Go to the portal</Link></Button>}
          <Button onClick={signOut} variant="outline">Sign out</Button>
        </div>
      </div>
    );

  const ctx: PartnerCtx = { therapistId: data.t.id, name: data.t.display_name, timezone: data.t.timezone, userId: user.id, email: user.email ?? "", isAdmin: data.a.isAdmin, isMember: data.a.isMember };
  const initials = data.t.display_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <Ctx.Provider value={ctx}>
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-4 sm:px-6">
            <Link to="/therapist" className="shrink-0"><img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="h-10 max-w-40 object-contain" /></Link>
            <span className="hidden text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-dark sm:inline">Therapist</span>
            <nav aria-label="Therapist" className="ml-auto hidden gap-1 md:flex">
              {nav.map((i) => (
                <Link key={i.to} to={i.to} activeOptions={{ exact: "exact" in i }} className="whitespace-nowrap rounded-md px-2.5 py-2 text-sm text-muted-foreground hover:text-foreground" activeProps={{ className: "whitespace-nowrap rounded-md px-2.5 py-2 text-sm font-semibold text-primary" }}>{i.label}</Link>
              ))}
            </nav>
            <span className="ml-auto md:hidden" />
            <DropdownMenu>
              <DropdownMenuTrigger aria-label="Open account menu" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-on-dark">{initials}</DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <div className="px-2 py-1.5 text-sm"><p className="font-semibold">{ctx.name}</p><p className="text-muted-foreground">{ctx.email}</p></div>
                <DropdownMenuItem asChild><Link to="/mfa" search={{ optional: true }}><Shield /> Two-factor & recovery codes</Link></DropdownMenuItem>
                <DropdownMenuItem onClick={async () => { await log({ data: { action: "auth.sign_out_all" } }).catch(() => undefined); await supabase.auth.signOut({ scope: "global" }); navigate({ to: "/", replace: true }); }}><LogOut /> Sign out of all devices</DropdownMenuItem>
                {(ctx.isMember || ctx.isAdmin) && <DropdownMenuItem asChild><Link to="/home"><Home /> Member portal</Link></DropdownMenuItem>}
                <DropdownMenuItem onClick={signOut}><LogOut /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <IdleGuard minutes={idleMinutesFor(data.a, sec)} absoluteHours={absoluteHoursFor(data.a, sec)} onSignOut={signOut} />
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10"><Outlet /></main>
        <div className="pb-20 md:pb-0"><SiteFooter signedIn={false} /></div>
        <nav aria-label="Therapist mobile" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
          {nav.map((i) => {
            const Icon = icons[i.to];
            return (
              <Link key={i.to} to={i.to} activeOptions={{ exact: "exact" in i }} className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight text-muted-foreground" activeProps={{ className: "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight font-semibold text-primary" }}>
                <Icon className="h-5 w-5" aria-hidden />
                <span className="text-center">{i.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </Ctx.Provider>
  );
}
