import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { ANSWER_DRAFTS, ANSWER_MODULES, type AnswerDraftId } from "@/lib/answers-navigation";
import { AnswersNav } from "@/components/AnswersNav";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";
import { ArtifactRail } from "@/components/ArtifactRail";

export async function AnswersDraftPage({ module: moduleId }: { module: AnswerDraftId }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const module = ANSWER_DRAFTS[moduleId];
  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>AEO · {module.label}</h1>
      <p>{module.description}</p>
    </header>
    <AnswersNav current={moduleId} />
    <div className="drafting-shape">
      <ArtifactRail
        tenantId={tenant.id}
        kind={module.kind}
        relatedLinks={module.audits.map(id => ({ href: ANSWER_MODULES[id].href, label: `Inspect ${ANSWER_MODULES[id].label.toLowerCase()} findings` }))}
      />
      <WorkspaceArtifacts
        tenantId={tenant.id}
        kind={module.kind}
        title={`${module.label} drafts`}
        description="All review statuses are included. Open an artifact in Content studio to inspect its recorded content, lint output and review record. A draft does not establish that a change was implemented."
        emptyTitle={module.emptyLabel}
        emptyDescription="No draft of this kind has been recorded for this brand. Audit findings are available through the links above."
      />
    </div>
  </div>;
}
