import { SearchWorkspacePage } from "@/components/SearchWorkspacePage";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function KeywordResearchPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <SearchWorkspacePage module="keywords" searchParams={searchParams} />;
}
