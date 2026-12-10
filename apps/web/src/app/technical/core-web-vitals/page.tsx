import Link from "next/link";
import { db } from "@/lib/db";
import { FiguresPage, type FigureCard } from "@/components/FiguresPage";
import { TechnicalNav } from "@/components/TechnicalNav";
import { fetchArtifactsStatusBreakdown } from "@/lib/artifacts-data";

export const dynamic = "force-dynamic";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const millis = (ms: number) => `${Math.round(ms)} ms`;

// Google's published limits for each reading: at or under `good` is good, over `poor` is poor.
const cards = (series: string): FigureCard[] => [
  { key: "psi_performance_score", series, label: "Speed score, out of 100", how: "mean", show: (v) => `${Math.round(v)}`, words: ["higher", "lower"], unit: " points", good: 90, poor: 50, note: "Google's overall rating. 90 or more is good." },
  { key: "psi_lcp", series, label: "Main content appears in", how: "mean", lowerIsBetter: true, show: seconds, digits: 0, unit: " ms", words: ["slower", "faster"], good: 2500, poor: 4000, note: "Under 2.5 seconds is good." },
  { key: "psi_inp", series, label: "Responds to a tap in", how: "mean", lowerIsBetter: true, show: millis, digits: 0, unit: " ms", words: ["slower", "faster"], good: 200, poor: 500, note: "Under 200 ms is good." },
  { key: "psi_cls", series, label: "Layout shift while loading", how: "mean", lowerIsBetter: true, show: (v) => v.toFixed(2), digits: 2, words: ["more", "less"], good: 0.1, poor: 0.25, note: "Under 0.1 is good. It measures how much the page jumps." },
];

export default function CoreWebVitalsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  return <FiguresPage
    title="Core Web Vitals"
    description="How fast the site loads and responds, tested by Google PageSpeed every day on a phone and on a desktop."
    navigation={<TechnicalNav current="cwv" />}
    route="/technical/core-web-vitals"
    searchParams={searchParams}
    groups={[{ heading: "On phones", cards: cards("mobile_lab") }, { heading: "On desktop", cards: cards("desktop_lab") }]}
    after={async (tenantId) => {
      const status = await fetchArtifactsStatusBreakdown(db, tenantId, { kind: "page_speed_recommendations" });
      const ready = status.find((row) => row.status === "pending_review")?.count ?? 0;
      return <section className="activity-panel">
        <h2>Recommendations to make the site faster</h2>
        <div className="overview-allowance">
          <div><strong>{ready}</strong><span>ready for your review</span></div>
          <Link href="/studio?kind=page_speed_recommendations" className={`findings-button${ready ? "" : " overview-button-quiet"}`}>{ready ? "Review them" : "Open"}</Link>
        </div>
        <p className="activity-note">Each recommendation covers the site as a whole.</p>
      </section>;
    }}
  />;
}
