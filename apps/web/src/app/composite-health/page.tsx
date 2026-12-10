import Link from "next/link";
import { FiguresPage, type FigureCard } from "@/components/FiguresPage";

export const dynamic = "force-dynamic";

const score = (key: string, label: string, note?: string): FigureCard => ({ key, label, how: "latest", show: (v) => `${Math.round(v)}`, words: ["higher", "lower"], unit: " points", good: 80, poor: 50, note });

export default function CompositeHealthPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  return <FiguresPage
    title="Health score"
    description="One score out of 100 for the site, and one for each of its three areas, worked out every day."
    route="/composite-health"
    searchParams={searchParams}
    groups={[{ cards: [
      score("health_score_overall", "Overall health, out of 100", "The average of the three areas."),
      score("health_score_seo", "Search (SEO), out of 100"),
      score("health_score_aeo", "Answers (AEO), out of 100"),
      score("health_score_geo", "AI presence (GEO), out of 100"),
    ] }]}
    after={() => <section className="activity-panel">
      <h2>How each score is worked out</h2>
      {/* Mirrors WEIGHT_FINDINGS, WEIGHT_TRENDS and WEIGHT_FRESHNESS in packages/tasks/src/health-score. */}
      <dl className="overview-work">
        <div><dt>Open issues: fewer and less serious issues score higher</dt><dd>50%</dd></div>
        <div><dt>Recent trends: figures moving the right way score higher</dt><dd>30%</dd></div>
        <div><dt>Current data: recent checks score higher than stale ones</dt><dd>20%</dd></div>
      </dl>
      <p className="activity-note">Each part is out of 100. 80 or more is good; under 50 is poor. The breakdown for each area is on the <Link href="/">Overview</Link>, and what to fix is in the <Link href="/opportunities">work queue</Link>.</p>
    </section>}
  />;
}
