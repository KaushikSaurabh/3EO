import { AnswersAuditPage } from "@/components/AnswersAuditPage";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function CrawlerAccessPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <AnswersAuditPage module="crawler" searchParams={searchParams} />;
}
