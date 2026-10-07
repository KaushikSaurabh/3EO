import { FindingsListPage, type FindingsSearchParams } from "@/components/FindingsListPage";

export const dynamic = "force-dynamic";

export default function OpportunitiesPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <FindingsListPage
    searchParams={searchParams}
    route="/opportunities"
    title="Opportunities"
    description="Investigate findings, inspect their evidence, and follow up on recorded work."
  />;
}
