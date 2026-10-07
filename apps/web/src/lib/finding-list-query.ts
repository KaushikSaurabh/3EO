import type { FindingListFilters } from "./findings-data";

export type FindingsSearchParams = Record<string, string | string[] | undefined>;

export function findingListQuery(query: FindingsSearchParams, defaultStatus: "open" | "all" = "open") {
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const requestedStatus = first(query.status);
  const status: FindingListFilters["status"] = requestedStatus === "open" || requestedStatus === "resolved" || requestedStatus === "all" ? requestedStatus : defaultStatus;
  const severity = first(query.severity)?.trim().slice(0, 80) || undefined;
  const requestedPage = Number(first(query.page));
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000 ? requestedPage : 1;
  return { status, severity, page };
}
