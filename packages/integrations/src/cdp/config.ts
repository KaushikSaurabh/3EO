export const WEB_QUERIES_UNAVAILABLE = "WEB_QUERIES_UNAVAILABLE";
export function reportedWebQueries(
	queries: string[],
	{ webSearch = true, searchProven = true }: { webSearch?: boolean; searchProven?: boolean } = {},
): string[] {
	if (!webSearch) return [];
	if (queries.length > 0) return queries;
	return searchProven ? [WEB_QUERIES_UNAVAILABLE] : [];
}
