import { createFileRoute, redirect } from "@tanstack/react-router";

/** Maps legacy `/o/{slug}/...` paths to the clean HBT paths, keeping the query string (podcast deep links). */
export function legacyPath(splat: string) {
  const parts = splat.split("/").filter(Boolean);
  if (!parts.length) return "/home";
  if (parts[0] === "courses") return "/masterclass";
  if (parts[0] === "c" && parts[1]) return `/masterclass/${parts.slice(1).join("/")}`;
  return `/${parts.join("/")}`;
}

export const Route = createFileRoute("/o/$slug/$")({
  beforeLoad: ({ params, location }) => {
    throw redirect({ href: legacyPath(params._splat ?? "") + (location.searchStr ?? ""), replace: true });
  },
});
