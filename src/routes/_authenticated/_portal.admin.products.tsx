import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_portal/admin/products")({
  beforeLoad: () => { throw redirect({ to: "/admin/programs" }); },
});
