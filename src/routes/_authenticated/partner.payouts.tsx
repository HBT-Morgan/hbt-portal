import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/partner/payouts")({ beforeLoad: () => { throw redirect({ to: "/therapist/payouts", replace: true }); } });
