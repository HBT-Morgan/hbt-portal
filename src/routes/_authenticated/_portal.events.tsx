import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/events")({ beforeLoad: () => { throw redirect({ to: "/support-groups", replace: true }); } });
