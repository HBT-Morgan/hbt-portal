import { createFileRoute, redirect } from "@tanstack/react-router";

/** Legacy `/o/{slug}` link → HBT home. */
export const Route = createFileRoute("/o/$slug/")({
  beforeLoad: () => {
    throw redirect({ href: "/home", replace: true });
  },
});
