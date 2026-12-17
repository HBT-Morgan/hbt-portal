import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/admin/partners")({ beforeLoad: () => { throw redirect({ to: "/admin/therapists", replace: true }); } });
