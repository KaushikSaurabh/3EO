import { notFound } from "next/navigation";
import { fetchFindingPageData } from "@/lib/finding-page-data";
import { FindingDetail, FINDING_STAGES, type FindingStage } from "@/components/FindingDetail";

export const dynamic = "force-dynamic";

export default async function FindingStagePage({ params }: { params: Promise<{ id: string; stage: string }> }) {
  const { id, stage } = await params;
  if (!FINDING_STAGES.includes(stage as FindingStage)) notFound();
  const data = await fetchFindingPageData(id);
  if (!data) return <div><h1>No tenant found</h1><p style={{ color: "var(--muted)" }}>The tenants table is empty - nothing to show yet.</p></div>;
  return <FindingDetail tenantName={data.tenant.name} finding={data.finding} artifacts={data.artifacts} stage={stage as FindingStage} />;
}
