import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { MonitorRail } from "@/components/MonitorRail";
import { ContentNav } from "@/components/ContentNav";
import { WorkspaceArtifacts } from "@/components/WorkspaceArtifacts";

export const dynamic = "force-dynamic";

export default async function InternalLinksPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  return <div>
    <div className="monitor-shape">
      <FindingsListPage
        tenant={tenant}
        searchParams={searchParams}
        route="/content/internal-links"
        title="SEO · Internal links"
        description="Inspect recorded audit findings and review remediation drafts for this brand."
        taskId="internal-linking-audit"
        defaultStatus="all"
        emptyLabel="No internal link audit findings recorded"
        navigation={<ContentNav current="links" />}
      />
      <MonitorRail
        tenantId={tenant.id}
        taskId="internal-linking-audit"
        status="all"
        relatedLinks={[{ href: "#internal-link-remediation", label: "Review remediation drafts" }]}
      />
    </div>
    <div id="internal-link-remediation">
      <WorkspaceArtifacts
        tenantId={tenant.id}
        kind="internal_linking_remediation"
        title="Internal link remediation"
        description="Remediation drafts are listed by period. A draft does not establish that a link has been fixed."
        emptyTitle="No internal link remediation drafts recorded"
        emptyDescription="No internal link remediation draft has been recorded for this brand."
      />
    </div>
  </div>;
}
