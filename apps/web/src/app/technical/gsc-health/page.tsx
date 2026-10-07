import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { TechnicalNav } from "@/components/TechnicalNav";

export const dynamic = "force-dynamic";

export default function GSCTechnicalHealthPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <FindingsListPage
    searchParams={searchParams}
    route="/technical/gsc-health"
    title="Technical SEO · GSC technical health"
    description="Recorded Google Search Console coverage and indexing findings."
    taskId="gsc-technical-health"
    navigation={<TechnicalNav current="gsc" />}
  />;
}
