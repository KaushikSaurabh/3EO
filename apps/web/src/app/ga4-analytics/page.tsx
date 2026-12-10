import { FiguresPage } from "@/components/FiguresPage";
import { ContentNav } from "@/components/ContentNav";

export const dynamic = "force-dynamic";

const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export default function GA4AnalyticsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  return <FiguresPage
    title="Website visits"
    description="Who came to the site and what they did, from Google Analytics."
    navigation={<ContentNav current="ga4" />}
    route="/ga4-analytics"
    searchParams={searchParams}
    groups={[{ cards: [
      { key: "ga4_sessions", label: "Visits to the site", how: "sum", show: (v) => whole.format(v) },
      { key: "ga4_active_users", label: "Active visitors a day", how: "mean", show: (v) => v.toFixed(1), digits: 1 },
      { key: "ga4_conversions", label: "Goals completed", how: "sum", show: (v) => whole.format(v) },
      { key: "ga4_engagement_rate", label: "Visits where the person engaged", how: "mean", scale: 100, show: (v) => `${v.toFixed(0)}%`, digits: 0, unit: " points", words: ["higher", "lower"], note: "Engaged means they stayed, scrolled or completed a goal." },
    ] }]}
  />;
}
