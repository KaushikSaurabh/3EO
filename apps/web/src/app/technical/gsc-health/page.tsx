import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { MonitorRail } from "@/components/MonitorRail";
import { TechnicalNav } from "@/components/TechnicalNav";

export const dynamic = "force-dynamic";

export default async function GSCTechnicalHealthPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  return <div className="monitor-shape">
    <FindingsListPage
      tenant={tenant}
      searchParams={searchParams}
      route="/technical/gsc-health"
      title="Technical SEO · GSC technical health"
      description="Recorded Google Search Console coverage and indexing findings."
      taskId="gsc-technical-health"
      navigation={<TechnicalNav current="gsc" />}
    />
    <MonitorRail tenantId={tenant.id} taskId="gsc-technical-health" status="open" />
  </div>;
}
