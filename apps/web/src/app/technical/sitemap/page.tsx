import { IssueCheckPage } from "@/components/CheckPage";
import { TechnicalNav } from "@/components/TechnicalNav";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function SitemapMonitoringPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <IssueCheckPage
    title="Sitemap monitoring"
    description="Whether the sitemap can be fetched, is submitted to Google and is valid. Search engines and AI crawlers use it to find the pages."
    navigation={<TechnicalNav current="sitemap" />}
    route="/technical/sitemap"
    searchParams={searchParams}
    taskId="sitemap-review"
    links={[{ href: "/technical/gsc-health", label: "Google indexing health" }, { href: "/settings/brand", label: "Sitemap address in Brand settings" }]}
  />;
}
