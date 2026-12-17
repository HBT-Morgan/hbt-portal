import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { HelpCircle, LogOut, Settings, Shield, ShieldCheck, Stethoscope } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { useIsMobile } from "@/hooks/use-mobile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export function useProfileCard(userId: string) {
  return useQuery({
    queryKey: ["profile-card", userId],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("first_name, last_name, avatar_path").eq("id", userId).maybeSingle();
      let url: string | null = null;
      if (data?.avatar_path) url = (await supabase.storage.from("avatars").createSignedUrl(data.avatar_path, 3600)).data?.signedUrl ?? null;
      return { firstName: data?.first_name ?? null, lastName: data?.last_name ?? null, url };
    },
    staleTime: 30 * 60e3,
  });
}

export function Avatar({ url, initials, size = 36 }: { url: string | null | undefined; initials: string; size?: number }) {
  return url ? (
    <img src={url} alt="" width={size} height={size} className="rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="flex items-center justify-center rounded-full bg-navy text-xs font-semibold text-on-dark" style={{ width: size, height: size }}>{initials}</span>
  );
}

export function AvatarMenu({ onSignOut }: { onSignOut: () => void }) {
  const ctx = useOrg();
  const { data } = useProfileCard(ctx.userId);
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const name = [data?.firstName, data?.lastName].filter(Boolean).join(" ");
  const initials = ((data?.firstName?.[0] ?? "") + (data?.lastName?.[0] ?? "")).toUpperCase() || (ctx.email[0] ?? "?").toUpperCase();
  const trigger = (
    <button type="button" aria-label="Open account menu" className="rounded-full ring-offset-2 ring-offset-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Avatar url={data?.url} initials={initials} />
    </button>
  );
  const close = () => setOpen(false);
  const item = (to: "/profile" | "/help" | "/therapist" | "/admin", icon: ReactNode, label: string, hash?: string) => (
    <Link to={to} {...(hash ? { hash } : {})} onClick={close} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-row-hover">{icon}{label}</Link>
  );
  const body = (
    <div className="space-y-1">
      <div className="flex items-center gap-3 border-b px-3 pb-3">
        <Avatar url={data?.url} initials={initials} size={44} />
        <div className="min-w-0">
          {name && <p className="truncate font-semibold">{name}</p>}
          <p className="truncate text-sm text-muted-foreground">{ctx.email}</p>
        </div>
      </div>
      {item("/profile", <Settings className="h-4 w-4 text-primary" />, "Profile settings")}
      {item("/profile", <ShieldCheck className="h-4 w-4 text-primary" />, "Privacy", "privacy")}
      {item("/help", <HelpCircle className="h-4 w-4 text-primary" />, "Get Help")}
      {item("/profile", <Shield className="h-4 w-4 text-primary" />, "Security", "security")}
      {ctx.isTherapist && item("/therapist", <Stethoscope className="h-4 w-4 text-primary" />, "Therapist portal")}
      {ctx.isAdmin && item("/admin", <Shield className="h-4 w-4 text-primary" />, "Admin")}
      <button type="button" onClick={() => { close(); onSignOut(); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-row-hover"><LogOut className="h-4 w-4 text-primary" />Sign out</button>
    </div>
  );
  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent><DrawerHeader className="sr-only"><DrawerTitle>Account</DrawerTitle></DrawerHeader><div className="p-4 pb-8">{body}</div></DrawerContent>
      </Drawer>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">{body}</PopoverContent>
    </Popover>
  );
}
