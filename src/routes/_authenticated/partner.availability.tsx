import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/partner/availability")({ beforeLoad: () => { throw redirect({ to: "/therapist/availability", replace: true }); } });
