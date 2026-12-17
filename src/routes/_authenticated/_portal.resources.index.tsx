import { createFileRoute, notFound } from '@tanstack/react-router';
import { MyFreeResources } from '@/components/free-tools/FreeResources';
import { resourceHead, RESOURCES, QUIZZES } from '@/lib/free-tools/catalog';
export const Route=createFileRoute('/_authenticated/_portal/resources/')({
   head: () => resourceHead('Free Resources'),
  component: Page,
});
function Page() {return <MyFreeResources/>;}
