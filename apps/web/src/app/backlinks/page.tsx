import { db } from "@/lib/db";
import { FiguresPage } from "@/components/FiguresPage";
import { ArtifactTable } from "@/components/ArtifactTable";
import { fetchArtifactsList } from "@/lib/artifacts-data";
import { PAID_DATA_LIVE } from "@/lib/activity-data";

export const dynamic = "force-dynamic";

const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export default function BacklinksPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  return <FiguresPage
    title="Backlinks"
    description="How many other sites link to this one, and how strong those links are."
    route="/backlinks"
    searchParams={searchParams}
    sample={!PAID_DATA_LIVE}
    groups={[{ cards: [
      { key: "backlinks_summary", label: "Links from other sites", how: "latest", show: (v) => whole.format(v) },
      { key: "backlinks_summary", field: "referringDomains", label: "Sites that link here", how: "latest", show: (v) => whole.format(v) },
      { key: "backlinks_summary", field: "rank", label: "Link strength", how: "latest", show: (v) => whole.format(v), words: ["higher", "lower"], unit: " points", note: "A score for the strength of the links. It is not a position in search results." },
      { key: "backlinks_summary", field: "backlinksSpamScore", label: "Spam score of the links", how: "latest", lowerIsBetter: true, show: (v) => whole.format(v), words: ["higher", "lower"], unit: " points", note: "Lower is better." },
    ] }]}
    after={async (tenantId) => {
      const lists = await fetchArtifactsList(db, tenantId, { kind: "backlink_list" }, 50, 0);
      return <>
        <h2 className="overview-section-title">Lists of the links</h2>
        {lists.items.length ? <details className="queue-list">
          <summary>Show all {lists.items.length} lists</summary>
          <ArtifactTable items={lists.items} />
        </details> : <p className="finding-muted">No list of links has been prepared yet.</p>}
        <p className="activity-note">Each list shows where a link comes from, where it points, its anchor text and whether it passes authority.</p>
      </>;
    }}
  />;
}
