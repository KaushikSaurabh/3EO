import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchFindingDetail, fetchArtifactsForRun } from "@/lib/findings-data";

export async function fetchFindingPageData(id: string) {
  // Findings have UUID identifiers. Reject malformed links before Postgres
  // attempts to cast them, so these requests get a 404 rather than a DB error.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return null;
  const finding = await fetchFindingDetail(db, tenant.id, id);
  if (!finding) notFound();
  // Artifacts share the finding's run, not a direct finding-artifact FK.
  // Let fetch failures propagate; an empty result is a different state.
  const artifacts = await fetchArtifactsForRun(db, tenant.id, finding.run_id);
  return { tenant, finding, artifacts };
}
