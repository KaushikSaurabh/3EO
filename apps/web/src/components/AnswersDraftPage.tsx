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
        description="Open a draft to read it and approve it. Approving a draft does not change the site."
        emptyTitle={module.emptyLabel}
        emptyDescription="No draft of this kind has been prepared for this brand yet. The audit results are under the links above."
      />
    </div>
  </div>;
}
