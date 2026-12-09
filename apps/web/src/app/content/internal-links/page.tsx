import { IssueCheckPage } from "@/components/CheckPage";
import { ContentNav } from "@/components/ContentNav";
import { studioPageHref } from "@/lib/artifact-presentation";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function InternalLinksPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <IssueCheckPage
    title="Internal links"
    description="Pages that are hard to reach through the site's own links. Well-linked pages are found and ranked more easily."
    navigation={<ContentNav current="links" />}
    route="/content/internal-links"
    searchParams={searchParams}
    taskId="internal-linking-audit"
    drafts={[{ kind: "internal_linking_remediation", label: "Link fixes drafted", href: studioPageHref({ kind: "internal_linking_remediation" }, 1) }]}
  />;
}
