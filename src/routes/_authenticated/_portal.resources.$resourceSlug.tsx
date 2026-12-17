import { createFileRoute, notFound } from '@tanstack/react-router';
import { ResourcePage } from '@/components/free-tools/FreeResources';
import { resourceHead, RESOURCES, QUIZZES } from '@/lib/free-tools/catalog';
export const Route=createFileRoute('/_authenticated/_portal/resources/$resourceSlug')({
  beforeLoad: ({params}) => { if (!RESOURCES.some(r=>r.slug===params.resourceSlug)) throw notFound(); },
  head: ({params}) => resourceHead(RESOURCES.find(r=>r.slug===params.resourceSlug)?.title ?? 'Free resource'),
  component: Page,
});
function Page() { const { resourceSlug } = Route.useParams(); const item=RESOURCES.find(r=>r.slug===resourceSlug); return item ? <ResourcePage key={item.slug} slug={item.slug}/> : null; }
