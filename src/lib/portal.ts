import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Org = Database["public"]["Tables"]["organizations"]["Row"];
export type Course = Database["public"]["Tables"]["courses"]["Row"];
export type Module = Database["public"]["Tables"]["modules"]["Row"];
export type Lesson = Database["public"]["Tables"]["lessons"]["Row"];
export type Resource = Database["public"]["Tables"]["lesson_resources"]["Row"];
export type Progress = Database["public"]["Tables"]["lesson_progress"]["Row"];

export const PORTAL_MODULES = ["courses", "downloads", "podcast", "sessions"] as const;
export type PortalModule = (typeof PORTAL_MODULES)[number];
export type ModuleFlags = Record<PortalModule, { enabled: boolean; requiresEntitlement: boolean }>;
export const MODULE_LABELS: Record<PortalModule, string> = { courses: "MasterClass", downloads: "Guides & Tools", podcast: "Podcast Library", sessions: "1 on 1 Sessions" };

export function toModuleFlags(rows: { module: string; enabled: boolean; requires_entitlement: boolean }[]): ModuleFlags {
  const flags = Object.fromEntries(PORTAL_MODULES.map((m) => [m, { enabled: false, requiresEntitlement: false }])) as ModuleFlags;
  for (const r of rows) if (r.module in flags) flags[r.module as PortalModule] = { enabled: r.enabled, requiresEntitlement: r.requires_entitlement };
  return flags;
}

export function useAuthUser() {
  return useQuery({
    queryKey: ["auth-user"],
    queryFn: async () => (await supabase.auth.getUser()).data.user,
  });
}

export function useIsSuper(userId?: string) {
  return useQuery({
    queryKey: ["is-super", userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data } = await supabase.from("platform_admins").select("user_id").eq("user_id", userId!).maybeSingle();
      return !!data;
    },
  });
}

export type OrgCtx = {
  org: Org;
  userId: string;
  email: string;
  firstName: string | null;
  isAdmin: boolean;
  isSuper: boolean;
  isTherapist: boolean;
  modules: ModuleFlags;
};
export const OrgContext = createContext<OrgCtx | null>(null);
export function useOrg() {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error("useOrg outside org layout");
  return ctx;
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Normalizes a pasted YouTube/Vimeo link or iframe snippet to an embeddable URL. */
export function toEmbedUrl(raw: string) {
  const iframe = raw.match(/src=["']([^"']+)["']/);
  const url = iframe?.[1] ?? raw.trim();
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www\.|m\.)/, "");
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.searchParams.get("v")) return `https://www.youtube.com/embed/${u.searchParams.get("v")}`;
      const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]+)/);
      if (m) return `https://www.youtube.com/embed/${m[2]}`;
    }
    if (host === "youtu.be") return `https://www.youtube.com/embed/${u.pathname.split("/")[1]}`;
    if (host === "vimeo.com") {
      const [id, hash] = u.pathname.split("/").filter(Boolean);
      if (/^\d+$/.test(id ?? "")) return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}`;
    }
    if (host === "loom.com") {
      const m = u.pathname.match(/^\/(share|embed)\/([\w-]+)/);
      if (m) return `https://www.loom.com/embed/${m[2]}`;
    }
    return url;
  } catch {
    return url;
  }
}

/** Orders lessons by module position, then lesson position. */
export function orderLessons(modules: Pick<Module, "id" | "position">[], lessons: Lesson[]) {
  const mpos = new Map(modules.map((m) => [m.id, m.position]));
  return [...lessons].sort(
    (a, b) => (mpos.get(a.module_id) ?? 0) - (mpos.get(b.module_id) ?? 0) || a.position - b.position,
  );
}

export function courseProgress(lessonIds: string[], progress: Pick<Progress, "lesson_id" | "completed_at">[]) {
  const done = new Set(progress.filter((p) => p.completed_at).map((p) => p.lesson_id));
  const completed = lessonIds.filter((id) => done.has(id)).length;
  const total = lessonIds.length;
  return { completed, total, percent: total ? Math.round((completed / total) * 100) : 0, done };
}

export async function signedFileUrl(path: string) {
  const { data } = await supabase.storage.from("lesson-files").createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}
