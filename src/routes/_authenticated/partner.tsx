import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_authenticated/partner")({ beforeLoad: ({location}) => {
  if(location.pathname.endsWith('/past')) throw redirect({to:'/therapist/past',replace:true});
  if(location.pathname.endsWith('/payouts')) throw redirect({to:'/therapist/payouts',replace:true});
  if(location.pathname.endsWith('/availability')) throw redirect({to:'/therapist/availability',replace:true});
  throw redirect({ to: "/therapist", replace: true });
} });
