import { AnswersAuditPage } from "@/components/AnswersAuditPage";
import type { FindingsSearchParams } from "@/lib/finding-list-query";

export const dynamic = "force-dynamic";

export default function ImageAltTextPage({ searchParams }: { searchParams: Promise<FindingsSearchParams> }) {
  return <AnswersAuditPage module="images" searchParams={searchParams} />;
}
