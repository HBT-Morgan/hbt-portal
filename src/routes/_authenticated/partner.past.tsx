import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/partner/past")({ beforeLoad: () => { throw redirect({ to: "/therapist/past", replace: true }); } });
