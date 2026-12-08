import { fetchFindingPageData } from "@/lib/finding-page-data";
import { FindingDetail } from "@/components/FindingDetail";

export const dynamic = "force-dynamic";

export default async function FindingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await fetchFindingPageData(id);
  if (!data) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  return <FindingDetail tenantName={data.tenant.name} finding={data.finding} artifacts={data.artifacts} />;
}
