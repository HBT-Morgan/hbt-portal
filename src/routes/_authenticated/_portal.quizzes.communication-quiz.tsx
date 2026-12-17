import {createFileRoute} from '@tanstack/react-router';
import {PortalQuiz} from '@/components/free-tools/PortalQuiz';
import {resourceHead} from '@/lib/free-tools/catalog';
export const Route=createFileRoute('/_authenticated/_portal/quizzes/communication-quiz')({
 head:()=>resourceHead('Stuck in a Communication Rut After the Affair?','Take your private Healing Broken Trust quiz and save your results.'),
 component:()=> <PortalQuiz slug="communication-quiz"/>,
});
