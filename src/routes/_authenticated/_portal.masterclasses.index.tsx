import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/masterclasses/")({ beforeLoad: () => { throw redirect({ to: "/masterclass", replace: true }); } });
