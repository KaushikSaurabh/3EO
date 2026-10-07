import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { GeoNav } from "@/components/GeoNav";
import { GEO_DISCOVERY_TYPE, GEO_FINDING_TYPES } from "@/lib/geo-navigation";

export const dynamic = "force-dynamic";

export default async function CitationTrackingPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const query = await searchParams;
  const requestedType = Array.isArray(query.findingType) ? query.findingType[0] : query.findingType;
  const selected = GEO_FINDING_TYPES.find(type => type.value === requestedType);
  const discovery = selected?.value === GEO_DISCOVERY_TYPE;
  return FindingsListPage({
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
}
