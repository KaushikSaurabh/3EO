import { DraftCheckPage } from "@/components/CheckPage";
import { GeoNav } from "@/components/GeoNav";

export const dynamic = "force-dynamic";

export default function BattlecardsPage() {
  return <DraftCheckPage
    title="Competitor battlecards"
    description="A briefing on each competitor: where they are named in AI answers and how to respond. Approving one changes nothing on the site."
    navigation={<GeoNav current="battlecards" />}
    kind="competitor_battlecard"
    audits={[{ label: "AI citation tracking", href: "/ai/citation-tracking", taskId: "ai-citation-tracking" }]}
  />;
}
