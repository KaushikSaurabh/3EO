import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FindingListItem, FindingListFilters } from "@/lib/findings-data";
import type { FindingsSearchParams } from "@/lib/finding-list-query";
import { FindingsListPage } from "@/components/FindingsListPage";
import { AnswersAuditPage } from "@/components/AnswersAuditPage";
import CrawlerPage from "@/app/answers/crawler-access/page";
import SchemaPage from "@/app/answers/schema-validation/page";
import DiscoveryPage from "@/app/answers/discovery-files/page";
import AltTextPage from "@/app/answers/image-alt-text/page";
import CitationPage from "@/app/answers/citation-setup/page";

const mocks = vi.hoisted(() => ({ findings: vi.fn(), tenant: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/findings-data", () => ({ fetchFindingsList: mocks.findings }));

// Synthetic observations are isolated to tests. No production connection.
function row(index: number, taskId = "ai-discovery-files-audit", findingType = "ai_discovery_file_missing"): FindingListItem {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    task_id: taskId, finding_type: findingType, severity: "warning",
    entity_url: `https://example.test/file-${index}.txt`,
    first_seen_at: new Date("2026-10-01T12:00:00Z"),
    last_seen_at: new Date("2026-10-07T12:00:00Z"), resolved_at: null,
  };
}

let records: FindingListItem[];
beforeEach(() => {
  vi.clearAllMocks();
  records = Array.from({ length: 390 }, (_, index) => row(index + 1));
  mocks.tenant.mockResolvedValue({ id: "pilot-tenant", name: "Test brand" });
  mocks.findings.mockImplementation(async (_db: unknown, tenantId: string, filters: FindingListFilters, limit: number, offset: number) => {
    expect(tenantId).toBe("pilot-tenant");
    const filtered = records.filter(item => item.task_id === filters.taskId &&
      (!filters.severity || item.severity === filters.severity) &&
      (filters.status === "resolved" ? item.resolved_at !== null : filters.status === "open" ? item.resolved_at === null : true));
    return { items: filtered.slice(offset, offset + limit), total: filtered.length };
  });
});

type ModulePage = (props: { searchParams: Promise<FindingsSearchParams> }) => ReactElement<Parameters<typeof AnswersAuditPage>[0]>;
async function renderPage(page: ModulePage, query: FindingsSearchParams = {}) {
  const moduleElement = page({ searchParams: Promise.resolve(query) });
  expect(moduleElement.type).toBe(AnswersAuditPage);
  // Round 012: AnswersAuditPage is now async (it resolves the tenant once
  // to share with both FindingsListPage and the monitor-shape rail) and
  // returns a wrapper <div className="monitor-shape"> with FindingsListPage
  // as its first child, not FindingsListPage directly.
  const wrapperElement = await AnswersAuditPage(moduleElement.props);
  const [listElement] = wrapperElement.props.children as [ReactElement<Parameters<typeof FindingsListPage>[0]>, ReactElement];
  expect(listElement.type).toBe(FindingsListPage);
  return renderToStaticMarkup(await FindingsListPage(listElement.props));
}

function links(html: string) {
  return Array.from(html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g), match => ({
    href: match[1].replace(/&amp;/g, "&"), text: match[2].replace(/<[^>]*>/g, "").trim(),
  }));
}

describe("AEO audit routes and real findings pagination", () => {
  it("follows Next through all eight pages, preserving filters and displaying each of 390 rows exactly once", async () => {
    const seen = new Set<string>();
    let query: FindingsSearchParams = { status: "open", severity: "warning" };
    for (let page = 1; page <= 8; page++) {
      const html = await renderPage(DiscoveryPage, query);
      expect(mocks.findings).toHaveBeenLastCalledWith({}, "pilot-tenant", {
        status: "open", severity: "warning", taskId: "ai-discovery-files-audit",
      }, 50, (page - 1) * 50);
      expect(html).toContain(`Page ${page} of 8`);
      const anchors = links(html);
      const rows = anchors.filter(link => link.href.startsWith("/findings/"));
      expect(rows).toHaveLength(page === 8 ? 40 : 50);
      for (const link of rows) {
        expect(seen.has(link.href)).toBe(false);
        seen.add(link.href);
      }
      const previous = anchors.find(link => link.text === "← Previous");
      if (page === 1) expect(previous).toBeUndefined();
      else {
        const url = new URL(previous!.href, "https://example.test");
        expect(url.pathname).toBe("/answers/discovery-files");
        expect(Number(url.searchParams.get("page") ?? "1")).toBe(page - 1);
        expect(url.searchParams.get("status")).toBe("open");
        expect(url.searchParams.get("severity")).toBe("warning");
      }
      const next = anchors.find(link => link.text === "Next →");
      if (page === 8) expect(next).toBeUndefined();
      else {
        expect(next).toBeDefined();
        const url = new URL(next!.href, "https://example.test");
        expect(url.pathname).toBe("/answers/discovery-files");
        expect(url.searchParams.get("page")).toBe(String(page + 1));
        expect(url.searchParams.get("status")).toBe("open");
        expect(url.searchParams.get("severity")).toBe("warning");
        query = Object.fromEntries(url.searchParams);
      }
    }
    expect(seen.size).toBe(390);
  });

  it("resets pagination with the GET filter form and shows the resolved empty state honestly", async () => {
    const html = await renderPage(DiscoveryPage, { page: "4", status: "open", severity: "warning" });
    expect(html).toContain('action="/answers/discovery-files"');
    expect(html).toContain('method="get"');
    expect(html).not.toContain('name="page"');
    const resolved = await renderPage(DiscoveryPage, { status: "resolved", severity: "warning" });
    expect(mocks.findings).toHaveBeenLastCalledWith({}, "pilot-tenant", {
      status: "resolved", severity: "warning", taskId: "ai-discovery-files-audit",
    }, 50, 0);
    expect(links(resolved).filter(link => link.href.startsWith("/findings/"))).toHaveLength(0);
    expect(links(resolved).find(link => link.text === "Next →")).toBeUndefined();
  });

  it.each([
    [CrawlerPage, "ai-crawler-audit", "No AI crawler access findings recorded"],
    [SchemaPage, "schema-validation", "No schema validation findings recorded"],
    [AltTextPage, "image-alt-audit", "No image alt-text audit findings recorded"],
  ] as const)("renders an honest empty task-scoped audit", async (page, taskId, heading) => {
    const html = await renderPage(page);
    expect(mocks.findings).toHaveBeenLastCalledWith({}, "pilot-tenant", {
      status: "all", severity: undefined, taskId,
    }, 50, 0);
    expect(html).toContain(heading);
    expect(links(html).filter(link => link.href.startsWith("/findings/"))).toHaveLength(0);
    expect(html).not.toContain("audit passed");
  });

  it("renders the single info citation setup finding with AEO/GEO context", async () => {
    records = [{ ...row(1, "ai-citation-setup-suggestion", "ai_citation_setup_suggestion"), severity: "info" }];
    const html = await renderPage(CitationPage);
    expect(html).toContain("1 finding");
    expect(html).toContain("GEO AI visibility");
    expect(links(html).filter(link => link.href.startsWith("/findings/"))).toHaveLength(1);
    expect(links(html).find(link => link.text === "Next →")).toBeUndefined();
  });

  it("keeps same-type fetch failures in separate modules and ignores a task override in the URL", async () => {
    records = [row(1, "ai-crawler-audit", "fetch_failed"), row(2, "ai-discovery-files-audit", "fetch_failed")];
    const crawler = await renderPage(CrawlerPage, { taskId: "ai-discovery-files-audit" });
    const discovery = await renderPage(DiscoveryPage);
    expect(links(crawler).filter(link => link.href.startsWith("/findings/"))).toEqual([{ href: `/findings/${records[0].id}`, text: "A page could not be fetched" }]);
    expect(links(discovery).filter(link => link.href.startsWith("/findings/"))).toEqual([{ href: `/findings/${records[1].id}`, text: "A page could not be fetched" }]);
  });

  it("recovers an out-of-range page without fabricating rows or offering a next page", async () => {
    const html = await renderPage(DiscoveryPage, { page: "9", status: "open", severity: "warning" });
    expect(mocks.findings.mock.calls.at(-1)?.[4]).toBe(400);
    expect(html).toContain("No findings on this page");
    const anchors = links(html);
    expect(anchors.find(link => link.text === "Return to the first page →")?.href).toBe("/answers/discovery-files?status=open&severity=warning");
    expect(anchors.find(link => link.text === "← Previous")?.href).toBe("/answers/discovery-files?status=open&severity=warning&page=8");
    expect(anchors.find(link => link.text === "Next →")).toBeUndefined();
  });

  it("propagates a query failure instead of rendering a clean empty audit", async () => {
    mocks.findings.mockRejectedValueOnce(new Error("query failed"));
    await expect(renderPage(CrawlerPage)).rejects.toThrow("query failed");
  });
});
