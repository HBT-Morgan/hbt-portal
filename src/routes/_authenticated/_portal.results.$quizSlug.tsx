import { createFileRoute, notFound } from '@tanstack/react-router';
import { QuizResultPage } from '@/components/free-tools/FreeResources';
import { resourceHead, RESOURCES, QUIZZES } from '@/lib/free-tools/catalog';
export const Route=createFileRoute('/_authenticated/_portal/results/$quizSlug')({
  beforeLoad: ({params}) => { if (!QUIZZES.some(r=>r.slug===params.quizSlug)) throw notFound(); },
  head: ({params}) => resourceHead(QUIZZES.find(r=>r.slug===params.quizSlug)?.title ?? 'Quiz result'),
  component: Page,
});
function Page() { const { quizSlug } = Route.useParams(); const item=QUIZZES.find(r=>r.slug===quizSlug); return item ? <QuizResultPage slug={item.slug}/> : null; }
