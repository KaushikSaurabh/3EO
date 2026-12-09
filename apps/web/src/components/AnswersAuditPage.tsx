import { IssueCheckPage } from "@/components/CheckPage";
import { AnswersNav } from "@/components/AnswersNav";
import { ANSWER_MODULES, ANSWER_DRAFTS, type AnswerModuleId } from "@/lib/answers-navigation";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export async function AnswersAuditPage({ module: moduleId, searchParams }: { module: AnswerModuleId; searchParams: Promise<FindingsSearchParams> }) {
  const module = ANSWER_MODULES[moduleId];
  const drafts = Object.values(ANSWER_DRAFTS).filter((draft) => draft.audits.some((audit) => audit === moduleId));
  return <IssueCheckPage
    title={module.label}
    description={module.description}
    navigation={<AnswersNav current={moduleId} />}
    route={module.href}
    searchParams={searchParams}
    taskId={module.taskId}
    drafts={drafts.map((draft) => ({ kind: draft.kind, label: `${draft.label} drafts`, href: draft.href }))}
  />;
}
