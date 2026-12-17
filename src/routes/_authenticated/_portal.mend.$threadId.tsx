import { createFileRoute, redirect } from "@tanstack/react-router";

// Legacy /mend/$threadId URL, the canonical route is /healing-guide/$threadId.
export const Route = createFileRoute("/_authenticated/_portal/mend/$threadId")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/healing-guide/$threadId", params: { threadId: params.threadId }, replace: true });
  },
});
