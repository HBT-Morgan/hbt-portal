import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/downloads/$collectionId")({ beforeLoad: ({ params }) => { throw redirect({ to: "/guides/$collectionId", params, replace: true }); } });
