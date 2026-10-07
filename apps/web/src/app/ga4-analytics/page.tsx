import { AnalyticsPage } from "@/components/AnalyticsPage";
import { ContentNav } from "@/components/ContentNav";

export const dynamic = "force-dynamic";

export default function GA4AnalyticsPage() {
  return <AnalyticsPage
    title="SEO · GA4 analytics"
    description="Recorded Google Analytics 4 performance: visits, active users, conversions and engagement."
    navigation={<ContentNav current="ga4" />}
    metrics={[
      { key: "ga4_sessions", label: "Sessions", description: "Recorded website sessions.", format: "number", color: "var(--seo)" },
      { key: "ga4_active_users", label: "Active users", description: "Active users for each recorded period.", format: "number", color: "var(--seo)" },
      { key: "ga4_conversions", label: "Conversions", description: "Conversions reported by Google Analytics 4.", format: "number", color: "var(--seo)" },
      { key: "ga4_engagement_rate", label: "Engagement rate", description: "Recorded engagement rate, displayed as a percentage.", format: "percent", color: "var(--seo)" },
    ]}
  />;
}
