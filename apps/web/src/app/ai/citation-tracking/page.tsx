import { IssueCheckPage } from "@/components/CheckPage";
import { GeoNav } from "@/components/GeoNav";
import { GEO_DISCOVERY_TYPE, GEO_FINDING_TYPES } from "@/lib/geo-navigation";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

// One check, two views: everything it found, or only the competitors AI assistants named.
export default async function CitationTrackingPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  const query = await searchParams;
  const requested = Array.isArray(query.findingType) ? query.findingType[0] : query.findingType;
  const discovery = requested === GEO_DISCOVERY_TYPE;
  return <IssueCheckPage
    title={discovery ? "Competitor discovery" : "AI citation tracking"}
    description={discovery
      ? "Competitors that AI assistants name alongside the brand when asked the tracked questions."
      : "What AI assistants say when asked the tracked questions: content gaps, competitors named, and how the questions branch."}
    navigation={<GeoNav current={discovery ? "discovery" : "citations"} />}
    route="/ai/citation-tracking"
    searchParams={Promise.resolve(query)}
    taskId="ai-citation-tracking"
    findingTypes={GEO_FINDING_TYPES}
    onlyType={discovery ? GEO_DISCOVERY_TYPE : undefined}
    results
    links={[{ href: "/ai/battlecards", label: "Competitor battlecards" }, { href: "/settings/brand", label: "Tracked questions in Brand settings" }]}
  />;
}
