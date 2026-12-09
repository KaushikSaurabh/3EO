import { DraftCheckPage } from "@/components/CheckPage";
import { ContentNav } from "@/components/ContentNav";

export const dynamic = "force-dynamic";

export default function OnPageContentHealthPage() {
  return <DraftCheckPage
    title="On-page content health"
    description="Pages whose content needs attention, each with a draft of what to change."
    navigation={<ContentNav current="health" />}
    kind="content_health_triage"
  />;
}
