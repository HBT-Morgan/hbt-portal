import { createFileRoute, redirect } from "@tanstack/react-router";

// Legacy /mend URL, the canonical route is /healing-guide.
export const Route = createFileRoute("/_authenticated/_portal/mend/")({
  beforeLoad: () => {
    throw redirect({ to: "/healing-guide", replace: true });
  },
});
