import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { MonitorRail } from "@/components/MonitorRail";
import { AnswersNav } from "@/components/AnswersNav";
import { ANSWER_MODULES, ANSWER_DRAFTS, type AnswerModuleId } from "@/lib/answers-navigation";

export async function AnswersAuditPage({ module: moduleId, searchParams }: {
  module: AnswerModuleId; searchParams: Promise<FindingsSearchParams>;
}) {
  const module = ANSWER_MODULES[moduleId];
  const drafts = Object.values(ANSWER_DRAFTS).filter(draft => draft.audits.some(audit => audit === moduleId));
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  return <div className="monitor-shape">
    <FindingsListPage
      tenant={tenant}
      searchParams={searchParams}
      route={module.href}
      title={`AEO · ${module.label}`}
      description={module.description}
      taskId={module.taskId}
      defaultStatus="all"
      emptyLabel={module.emptyLabel}
      navigation={<AnswersNav current={moduleId} />}
    />
    <MonitorRail
      tenantId={tenant.id}
      taskId={module.taskId}
      status="all"
      relatedLinks={drafts.map(draft => ({ href: draft.href, label: `Review ${draft.label.toLowerCase()} drafts` }))}
    />
  </div>;
}
