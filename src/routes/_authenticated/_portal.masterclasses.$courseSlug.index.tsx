import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/masterclasses/$courseSlug/")({ beforeLoad: ({ params }) => { throw redirect({ to: "/masterclass/$courseSlug", params, replace: true }); } });
