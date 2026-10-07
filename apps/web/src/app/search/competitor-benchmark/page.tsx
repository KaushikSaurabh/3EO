import { SearchWorkspacePage } from "@/components/SearchWorkspacePage";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function CompetitorBenchmarkPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <SearchWorkspacePage module="competitors" searchParams={searchParams} />;
}
