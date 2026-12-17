import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/downloads/")({ beforeLoad: () => { throw redirect({ to: "/guides", replace: true }); } });
