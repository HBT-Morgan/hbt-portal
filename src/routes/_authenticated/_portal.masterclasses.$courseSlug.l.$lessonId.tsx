import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/_portal/masterclasses/$courseSlug/l/$lessonId")({ beforeLoad: ({ params }) => { throw redirect({ to: "/masterclass/$courseSlug/l/$lessonId", params, replace: true }); } });
