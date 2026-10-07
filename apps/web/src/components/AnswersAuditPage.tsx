import Link from "next/link";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { AnswersNav } from "@/components/AnswersNav";
import { ANSWER_MODULES, ANSWER_DRAFTS, type AnswerModuleId } from "@/lib/answers-navigation";

export function AnswersAuditPage({ module: moduleId, searchParams }: {
  module: AnswerModuleId; searchParams: Promise<FindingsSearchParams>;
}) {
  const module = ANSWER_MODULES[moduleId];
  const drafts = Object.values(ANSWER_DRAFTS).filter(draft => draft.audits.some(audit => audit === moduleId));
  return <FindingsListPage
    searchParams={searchParams}
    route={module.href}
    title={`AEO · ${module.label}`}
    description={module.description}
    taskId={module.taskId}
    defaultStatus="all"
    emptyLabel={module.emptyLabel}
    navigation={<>
      <AnswersNav current={moduleId} />
      {drafts.length ? <nav className="finding-next" aria-label="Related AEO drafts">
        {drafts.map(draft => <Link key={draft.href} href={draft.href}>Review {draft.label.toLowerCase()} drafts →</Link>)}
      </nav> : null}
    </>}
  />;
}
