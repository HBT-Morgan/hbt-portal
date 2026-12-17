import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { BookOpen, Download, Headphones, Home, CalendarDays, Users, Presentation, MoreHorizontal, ChevronDown, HelpCircle, Settings, ShieldCheck, LogOut } from "lucide-react";
import { safeNext } from "@/lib/free-tools/catalog";
import { AvatarMenu } from "@/components/portal/AvatarMenu";
import { SessionReminder } from "@/components/portal/SessionReminder";
import { PurchaseReturn } from "@/components/portal/PurchaseReturn";
import { PhonePrompt } from "@/components/portal/PhonePrompt";
import { SiteFooter } from "@/components/portal/SiteFooter";
import { supabase } from "@/integrations/supabase/client";
import { OrgContext, type OrgCtx, toModuleFlags } from "@/lib/portal";
import { HBT_LOGO_URL, HBT_ORG_SLUG, PORTAL_NAME } from "@/lib/hbt";
import { portalSignedIn } from "@/lib/portal.functions";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MendLauncher } from "@/components/mend/MendLauncher";
import { IdleGuard, absoluteHoursFor, idleMinutesFor, loadAccess, mfaRequired, mfaStatus, useSecuritySettings } from "@/lib/security-client";
import { logEvent } from "@/lib/security.functions";

export const Route = createFileRoute("/_authenticated/_portal")({
  component: PortalLayout,
});

const items = [
  { to: "/home", label: "Home", short: "Home", icon: Home },
  { to: "/workshop", label: "Workshop", short: "Workshop", icon: Presentation },
  { to: "/masterclass", label: "MasterClass", short: "MasterClass", icon: BookOpen },
  { to: "/support-groups", label: "Support Groups", short: "Groups", icon: Users },
  { to: "/sessions", label: "1 on 1 Sessions", short: "Sessions", icon: CalendarDays },
] as const;
const primaryMobile = items.filter((item) => ["/home", "/workshop", "/masterclass", "/sessions"].includes(item.to));

function PortalLayout() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const signedIn = useServerFn(portalSignedIn);
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/admin");

  const log = useServerFn(logEvent);
  const sec = useSecuritySettings().data;
  const { data: access } = useQuery({
    queryKey: ["access", user.id],
    queryFn: async () => {
      const a = await loadAccess(user.id);
      return { ...a, mfa: mfaRequired(a) ? await mfaStatus() : ("ok" as const) };
    },
  });
  useEffect(() => {
    if (!access) return;
    if (access.mfa !== "ok") navigate({ to: "/mfa", replace: true });
    else if (access.isPartner && !access.isMember && !access.isAdmin) navigate({ to: "/therapist", replace: true });
  }, [access, navigate]);

  const { data, isLoading } = useQuery({
    queryKey: ["org-ctx", user.id],
    queryFn: async (): Promise<OrgCtx | null> => {
      const { data: org } = await supabase.from("organizations").select("*").eq("slug", HBT_ORG_SLUG).maybeSingle();
      if (!org) return null;
      const [{ data: m }, { data: isSuper }, { data: profile }, { data: mods }] = await Promise.all([
        supabase.from("org_members").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle(),
        supabase.rpc("is_super_admin", { _uid: user.id }),
        supabase.from("profiles").select("first_name").eq("id", user.id).maybeSingle(),
        supabase.from("org_modules").select("module, enabled, requires_entitlement").eq("org_id", org.id),
      ]);
      const { data: th } = await supabase.from("therapists").select("id").eq("org_id", org.id).eq("user_id", user.id).eq("active", true).maybeSingle();
      if (!m && !isSuper) return null;
      // All four sections are always on in the HBT Portal.
      const modules = toModuleFlags((mods ?? []).map((r) => ({ ...r, enabled: true })));
      for (const k of Object.keys(modules) as (keyof typeof modules)[]) modules[k].enabled = true;
      return {
        org,
        userId: user.id,
        email: user.email ?? "",
        firstName: profile?.first_name ?? null,
        isAdmin: m?.role === "client_admin" || !!isSuper,
        isSuper: !!isSuper,
        isTherapist: !!th,
        modules,
      };
    },
  });

  useEffect(() => {
    if (!access || access.mfa !== "ok") return;
    const key = `hbt-signed-in:${user.id}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    // Runs before org membership exists too: a brand-new self-serve member is provisioned here,
    // then the org context refetches so the "access isn't set up" screen clears.
    signedIn()
      .then(() => { if (!data) void qc.invalidateQueries({ queryKey: ["org-ctx", user.id] }); })
      .catch(() => undefined);
  }, [access, data, user.id, signedIn, qc]);

  async function signOut() {
    await log({ data: { action: "auth.sign_out" } }).catch(() => undefined);
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    try { localStorage.removeItem("hbt-signed-in-at"); } catch { /* ignore */ }
    navigate({ to: "/", replace: true });
  }

  if (isLoading || !access || access.mfa !== "ok") return <div className="p-10 text-muted-foreground">Loading…</div>;
  if (!data)
    return (
      <div className="mx-auto max-w-md p-16 text-center">
        <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="mx-auto h-14 object-contain" />
        <h1 className="mt-8 text-3xl">Your access isn't set up yet</h1>
        <p className="mt-3 text-muted-foreground">If you've just purchased, it can take a few minutes. Contact the HBT team if this continues.</p>
        <Button onClick={signOut} variant="outline" className="mt-6">Sign out</Button>
      </div>
    );

  const linkCls = "text-sm font-semibold text-foreground transition-colors hover:text-foreground";
  return (
    <OrgContext.Provider value={data}>
      <div className="min-h-screen bg-background pb-20 md:pb-0">
        <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <Link to="/home" className="flex shrink-0 items-center">
              <img src={HBT_LOGO_URL} alt={PORTAL_NAME} className="h-10 max-w-44 object-contain" />
            </Link>
            <nav className="ml-auto hidden items-center gap-3 lg:gap-5 md:flex">
              {items.map((i) => (
                <Link key={i.to} to={i.to} className={linkCls} activeProps={{ className: "border-b-2 border-gold pb-0.5 text-sm font-semibold text-terracotta-hover" }}>{i.label}</Link>
              ))}
              <DropdownMenu><DropdownMenuTrigger className={`${linkCls} inline-flex items-center gap-1`}>Free Tools <ChevronDown className="h-3.5 w-3.5" /></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem asChild><Link to="/podcast"><Headphones /> Podcast Library</Link></DropdownMenuItem><DropdownMenuItem asChild><Link to="/guides"><Download /> Guides &amp; Tools</Link></DropdownMenuItem><DropdownMenuItem asChild><Link to="/resources"><BookOpen /> Free Resources</Link></DropdownMenuItem></DropdownMenuContent></DropdownMenu>
            </nav>
            <AvatarMenu onSignOut={signOut} />
          </div>
        </header>
        {access && <IdleGuard minutes={idleMinutesFor(access, sec)} absoluteHours={absoluteHoursFor(access, sec)} onSignOut={signOut} />}
        {location.pathname !== "/home" && <SessionReminder />}
        <PurchaseReturn />
        <PhonePrompt userId={user.id} enabled={!!data && !isAdminRoute} />
        <Outlet />
        <SiteFooter />
        {!isAdminRoute && <MendLauncher />}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur md:hidden" aria-label="Portal">
          <div className="mx-auto flex max-w-lg justify-around">
            {primaryMobile.map((i) => (
              <Link key={i.to} to={i.to} className="flex min-w-16 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] text-muted-foreground" activeProps={{ className: "flex min-w-16 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-bold text-terracotta" }}>
                <i.icon className="h-5 w-5" />
                <span className="whitespace-nowrap">{i.short}</span>
              </Link>
            ))}
            <Drawer><DrawerTrigger asChild><button className="flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] text-muted-foreground"><MoreHorizontal className="h-5 w-5" /><span>More</span></button></DrawerTrigger><DrawerContent><DrawerHeader><DrawerTitle>More from HBT</DrawerTitle></DrawerHeader><div className="grid gap-2 p-4 pb-8 sm:grid-cols-2"><DrawerClose asChild><Link to="/support-groups" className="mobile-more-link"><Users /> Support Groups</Link></DrawerClose><DrawerClose asChild><Link to="/podcast" className="mobile-more-link"><Headphones /> Podcast Library</Link></DrawerClose><DrawerClose asChild><Link to="/guides" className="mobile-more-link"><Download /> Guides &amp; Tools</Link></DrawerClose><DrawerClose asChild><Link to="/resources" className="mobile-more-link"><BookOpen /> Free Resources</Link></DrawerClose><DrawerClose asChild><Link to="/profile" className="mobile-more-link"><Settings /> Profile settings</Link></DrawerClose><DrawerClose asChild><Link to="/profile" hash="privacy" className="mobile-more-link"><ShieldCheck /> Privacy</Link></DrawerClose><DrawerClose asChild><Link to="/help" className="mobile-more-link"><HelpCircle /> Get Help</Link></DrawerClose>{data.isAdmin && <DrawerClose asChild><Link to="/admin" className="mobile-more-link"><Settings /> Admin</Link></DrawerClose>}<DrawerClose asChild><button onClick={signOut} className="mobile-more-link"><LogOut /> Sign out</button></DrawerClose></div></DrawerContent></Drawer>
          </div>
        </nav>
      </div>
    </OrgContext.Provider>
  );
}
