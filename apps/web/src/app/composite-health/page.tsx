import { AnalyticsPage } from "@/components/AnalyticsPage";

export const dynamic = "force-dynamic";

export default function CompositeHealthPage() {
  return <AnalyticsPage
    title="Composite health"
    description="Recorded health scores across SEO, AEO and GEO, shown on a 0–100 scale."
    health
    metrics={[
      { key: "health_score_overall", label: "Composite health score", description: "Overall synthesis of the three pillars.", format: "score", color: "var(--accent)" },
      { key: "health_score_seo", label: "SEO health", description: "Recorded search engine optimization score.", format: "score", color: "var(--seo)" },
      { key: "health_score_aeo", label: "AEO health", description: "Recorded answer engine optimization score.", format: "score", color: "var(--violet)" },
      { key: "health_score_geo", label: "GEO health", description: "Recorded generative engine optimization score.", format: "score", color: "var(--geo)" },
    ]}
  />;
}
