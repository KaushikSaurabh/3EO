import { IssueCheckPage } from "@/components/CheckPage";
import { TechnicalNav } from "@/components/TechnicalNav";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function GSCTechnicalHealthPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <IssueCheckPage
    title="Google indexing health"
    description="What Google reports about indexing and coverage of the site. A page Google cannot index cannot appear in search."
    navigation={<TechnicalNav current="gsc" />}
    route="/technical/gsc-health"
    searchParams={searchParams}
    taskId="gsc-technical-health"
    links={[{ href: "/search-analytics", label: "Search analytics" }, { href: "/technical/sitemap", label: "Sitemap monitoring" }]}
  />;
}
