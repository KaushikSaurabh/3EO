import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { MonitorRail } from "@/components/MonitorRail";
import { TechnicalNav } from "@/components/TechnicalNav";

export const dynamic = "force-dynamic";

export default async function SitemapMonitoringPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  return <div className="monitor-shape">
    <FindingsListPage
      tenant={tenant}
      searchParams={searchParams}
      route="/technical/sitemap"
      title="Technical SEO · Sitemap monitoring"
      description="Recorded sitemap fetch, submission and validation findings."
      taskId="sitemap-review"
      navigation={<TechnicalNav current="sitemap" />}
    />
    <MonitorRail tenantId={tenant.id} taskId="sitemap-review" status="open" />
  </div>;
}
