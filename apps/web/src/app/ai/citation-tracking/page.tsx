import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { MonitorRail } from "@/components/MonitorRail";
import { GeoNav } from "@/components/GeoNav";
import { GEO_DISCOVERY_TYPE, GEO_FINDING_TYPES } from "@/lib/geo-navigation";

export const dynamic = "force-dynamic";

// Round 014: ai-citation-tracking is findings-only, no correlated metric
// (confirmed round 009) - it fits the "monitor" shape round 012 already
// built (findings table + real severity-breakdown rail), not a forced
// research-shape variant. Deliberately reuses MonitorRail rather than
// inventing a near-identical narrower rail just to match Signal's
// fixture-label grouping ("competitive") over the real data shape.
export default async function CitationTrackingPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const query = await searchParams;
  const requestedType = Array.isArray(query.findingType) ? query.findingType[0] : query.findingType;
  const selected = GEO_FINDING_TYPES.find(type => type.value === requestedType);
  const discovery = selected?.value === GEO_DISCOVERY_TYPE;
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const findings = await FindingsListPage({
    tenant,
    searchParams: Promise.resolve(query),
    route: "/ai/citation-tracking",
    title: discovery ? "GEO · Competitor discovery" : "GEO · AI citation tracking",
    description: discovery
      ? "Derived from AI citation tracking: only recorded discovered-competitor findings. This is a view of the same task, not a separate audit."
      : "Inspect recorded content gaps, discovered competitors, persona variants, prompt highlights, query fan-out and web query insights. Select a finding type to focus the list.",
    taskId: "ai-citation-tracking",
    defaultStatus: "all",
    emptyLabel: discovery ? "No competitor discovery observations recorded yet" : selected ? `No ${selected.label.toLowerCase()} observations recorded yet` : "No AI citation observations recorded yet",
    findingTypes: GEO_FINDING_TYPES,
    navigation: <GeoNav current={discovery ? "discovery" : "citations"} />,
  });

  return <div className="monitor-shape">
    {findings}
    <MonitorRail tenantId={tenant.id} taskId="ai-citation-tracking" status="all" relatedLinks={[{ href: "/ai/battlecards", label: "Review competitor battlecards" }]} />
  </div>;
}
