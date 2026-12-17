import { createFileRoute, redirect } from '@tanstack/react-router';
import { resourceHead, authSearch } from '@/lib/free-tools/catalog';
export const Route = createFileRoute('/login')({ validateSearch: authSearch, head: () => resourceHead('Sign in'), beforeLoad: ({ location }) => { throw redirect({ href: `/auth${location.searchStr}` }); } });
