import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";
import { TechnicalNav } from "@/components/TechnicalNav";

export const dynamic = "force-dynamic";

export default function SitemapMonitoringPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <FindingsListPage
    searchParams={searchParams}
    route="/technical/sitemap"
    title="Technical SEO · Sitemap monitoring"
    description="Recorded sitemap fetch, submission and validation findings."
    taskId="sitemap-review"
    navigation={<TechnicalNav current="sitemap" />}
  />;
}
