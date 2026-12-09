import { DraftCheckPage } from "@/components/CheckPage";
import { AnswersNav } from "@/components/AnswersNav";
import { ANSWER_DRAFTS, ANSWER_MODULES, type AnswerDraftId } from "@/lib/answers-navigation";

export async function AnswersDraftPage({ module: moduleId }: { module: AnswerDraftId }) {
  const module = ANSWER_DRAFTS[moduleId];
  return <DraftCheckPage
    title={module.label}
    description={module.description}
    navigation={<AnswersNav current={moduleId} />}
    kind={module.kind}
    audits={module.audits.map((id) => ({ label: ANSWER_MODULES[id].label, href: ANSWER_MODULES[id].href, taskId: ANSWER_MODULES[id].taskId }))}
  />;
}
