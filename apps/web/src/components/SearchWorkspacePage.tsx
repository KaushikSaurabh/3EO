import { Fragment } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { SEARCH_MODULES, type SearchModuleId } from "@/lib/search-navigation";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { SearchNav } from "@/components/SearchNav";
import { SearchMetricSeries } from "@/components/SearchMetricSeries";

export async function SearchWorkspacePage({ module: moduleId, searchParams }: {
  module: SearchModuleId; searchParams: Promise<FindingsSearchParams>;
}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const module = SEARCH_MODULES[moduleId];
  const [findings, ...metrics] = await Promise.all([
    FindingsListPage({ tenant, searchParams, route: module.href, title: `SEO · ${module.label}`,
      description: module.description, taskId: module.taskId, defaultStatus: "all", emptyLabel: module.emptyLabel,
      navigation: <SearchNav current={moduleId} /> }),
    ...module.metrics.map(metric => SearchMetricSeries({ tenantId: tenant.id, metric })),
  ]);
  return <div className="analytics-page search-workspace">
    {findings}
    <p className="analytics-scope">Metrics are independent of the findings filters. Up to 90 latest stored observations per metric and dimension. Dates use UTC. Missing days are not treated as zero; lines connect consecutive days only.</p>
    {metrics.map((series, index) => <Fragment key={module.metrics[index]!.key}>{series}</Fragment>)}
  </div>;
}
