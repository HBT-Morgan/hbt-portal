import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrg } from "@/lib/portal";
import { cn } from "@/lib/utils";

type MarkVariant = "launcher" | "light" | "dark";

export function useMendIcon() {
  const { org } = useOrg();
  return useQuery({
    queryKey: ["mend-icon", org.id],
    queryFn: async () => (await supabase.from("mend_settings").select("icon_url").eq("org_id", org.id).maybeSingle()).data?.icon_url ?? null,
    staleTime: 30 * 60e3,
  });
}

export function MendMark({ variant = "light", className, customUrl }: { variant?: MarkVariant; className?: string; customUrl?: string | null | undefined }) {
  if (customUrl) return <img src={customUrl} alt="" className={cn("object-contain", className)} />;
  const mark = (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("fill-none stroke-current", className)} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5.2 4.5h13.6a2.7 2.7 0 0 1 2.7 2.7v8.1a2.7 2.7 0 0 1-2.7 2.7H9l-4.8 3v-3.7a2.7 2.7 0 0 1-1.7-2.5V7.2a2.7 2.7 0 0 1 2.7-2.7Z" />
      <path d="M12 15.8 7.7 12a2.8 2.8 0 0 1 3.9-4l.4.5.4-.5a2.8 2.8 0 0 1 3.9 4L12 15.8Z" />
      <path d="m11.1 9.8 1.8 3.2M11.25 11.1l1-.55M11.9 12.25l1-.55" />
    </svg>
  );
  if (variant === "launcher") return <span className="flex items-center justify-center rounded-full bg-terracotta text-on-dark shadow-lg">{mark}</span>;
  return <span className={variant === "dark" ? "text-gold-light" : "text-navy"}>{mark}</span>;
}