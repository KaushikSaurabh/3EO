import { AnalyticsPage } from "@/components/AnalyticsPage";
import { SearchNav } from "@/components/SearchNav";

export const dynamic = "force-dynamic";

export default function SearchAnalyticsPage() {
  return <AnalyticsPage
    title="SEO · Search analytics"
    description="Recorded Google Search Console performance: search traffic, visibility and average position."
    navigation={<SearchNav current="analytics" />}
    metrics={[
      { key: "gsc_clicks", label: "Clicks", description: "Clicks from Google Search.", format: "number", color: "var(--seo)" },
      { key: "gsc_impressions", label: "Impressions", description: "Appearances in Google Search results.", format: "number", color: "var(--seo)" },
      { key: "gsc_ctr", label: "Click-through rate", description: "Recorded click-through rate, displayed as a percentage.", format: "percent", color: "var(--seo)" },
      { key: "gsc_position", label: "Average position", description: "Recorded average search position. Lower values mean a higher position.", format: "number", color: "var(--seo)" },
    ]}
  />;
}
