import { describe, it, expect, vi } from "vitest";
import { schemaValidationTask, toFindingsRows, type PageValidationResult } from "./index.js";
import type { SchemaIssue } from "./validator.js";

const samplePageResults: PageValidationResult[] = [
  {
    url: "https://example.com/about",
    issues: [
      {
        findingType: "schema_missing_field",
        severity: "error",
        detail: {
          message: "Missing required field 'url' for Organization schema",
          schemaType: "Organization",
          field: "url",
        },
      },
      {
        findingType: "schema_missing_field",
        severity: "warning",
        detail: {
          message: "Missing recommended field 'logo' for Organization schema",
          schemaType: "Organization",
          field: "logo",
        },
      },
    ],
  },
];

describe("toFindingsRows (pure)", () => {
  it("converts page issues into findings table rows", () => {
    const rows = toFindingsRows(samplePageResults, {
      tenantId: "t1",
      taskId: "schema-validation",
      runId: "r1",
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.tenant_id).toBe("t1");
    expect(rows[0]?.task_id).toBe("schema-validation");
    expect(rows[0]?.run_id).toBe("r1");
    expect(rows[0]?.entity_url).toBe("https://example.com/about");
    expect(rows[0]?.finding_type).toBe("schema_missing_field");
    expect(rows[0]?.severity).toBe("error");
    expect(rows[1]?.severity).toBe("warning");
  });

  it("returns empty array when there are no issues", () => {
    const rows = toFindingsRows([{ url: "https://example.com/", issues: [] }], {
      tenantId: "t1",
      taskId: "schema-validation",
      runId: "r1",
    });
    expect(rows).toEqual([]);
  });
});

describe("schemaValidationTask.steps[0] (fetch)", () => {
  it("fetches HTML via htmlFetcher client and validates JSON-LD blocks", async () => {
    const mockHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "name": "Example Corp"
          }
        </script>
      </head>
      <body></body>
      </html>
    `;

    const htmlFetcher = {
      fetchHtml: vi.fn().mockResolvedValue(mockHtml),
    };

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { htmlFetcher },
    };

    const result = await schemaValidationTask.steps[0]!.run(ctx as never, {
      urls: ["https://example.com/about"],
      runId: "run-123",
    });

    expect(htmlFetcher.fetchHtml).toHaveBeenCalledWith("https://example.com/about");
    expect(result.runId).toBe("run-123");
    expect(result.pageResults).toHaveLength(1);
    expect(result.pageResults[0]?.url).toBe("https://example.com/about");

    // "url" is missing for Organization -> expect an issue
    const issues = result.pageResults[0]?.issues as SchemaIssue[];
    expect(issues.some((i) => i.detail.field === "url")).toBe(true);
  });

  it("handles fetch errors gracefully by creating a malformed/error finding", async () => {
    const htmlFetcher = {
      fetchHtml: vi.fn().mockRejectedValue(new Error("Network timeout")),
    };

    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: { htmlFetcher },
    };

    const result = await schemaValidationTask.steps[0]!.run(ctx as never, {
      urls: ["https://example.com/failed"],
      runId: "run-456",
    });

    expect(result.pageResults).toHaveLength(1);
    expect(result.pageResults[0]?.issues[0]?.findingType).toBe("schema_malformed_json");
    expect(result.pageResults[0]?.issues[0]?.severity).toBe("error");
  });

  it("handles empty urls input gracefully", async () => {
    const ctx = {
      tenantId: "t1",
      db: {} as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await schemaValidationTask.steps[0]!.run(ctx as never, {
      urls: [],
      runId: "run-789",
    });

    expect(result.pageResults).toEqual([]);
  });
});

describe("schemaValidationTask.steps[1] (write)", () => {
  it("inserts findings into the findings table", async () => {
    const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
    const execute = vi.fn().mockResolvedValue(undefined);
    const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "id-1" }) });
    const values = vi.fn().mockReturnValue({ returning, execute });
    const insertInto = vi.fn().mockReturnValue({ values });

    const updateWhere1 = vi.fn().mockReturnValue({ execute });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const selectWhere5 = vi.fn().mockReturnValue({ executeTakeFirst });
    const selectWhere4 = vi.fn().mockReturnValue({ where: selectWhere5 });
    const selectWhere3 = vi.fn().mockReturnValue({ where: selectWhere4 });
    const selectWhere2 = vi.fn().mockReturnValue({ where: selectWhere3 });
    const selectWhere1 = vi.fn().mockReturnValue({ where: selectWhere2 });

    // For distinct select (resolution loop)
    const distinctWhere3 = vi.fn().mockReturnValue({ execute: vi.fn().mockResolvedValue([{ finding_type: "schema_missing_field" }]) });
    const distinctWhere2 = vi.fn().mockReturnValue({ where: distinctWhere3 });
    const distinctWhere1 = vi.fn().mockReturnValue({ where: distinctWhere2 });
    const distinct = vi.fn().mockReturnValue({ where: distinctWhere1 });

    const select = vi.fn((col) => {
      if (col === "id") return { where: selectWhere1 };
      return { distinct };
    });

    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = { insertInto, selectFrom, updateTable };

    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await schemaValidationTask.steps[1]!.run(ctx as never, {
      pageResults: samplePageResults,
      runId: "run-1",
    });

    expect(db.insertInto).toHaveBeenCalledWith("findings");
    expect(execute).toHaveBeenCalled();
    expect(result).toEqual({ written: 2 });
  });

  it("does not call db when pageResults contains no issues", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);

    const updateWhere1 = vi.fn().mockReturnValue({ execute });
    const updateWhere2 = vi.fn().mockReturnValue({ where: updateWhere1, execute });
    const updateWhere3 = vi.fn().mockReturnValue({ where: updateWhere2, execute });
    const updateWhere4 = vi.fn().mockReturnValue({ where: updateWhere3, execute });
    const updateWhere5 = vi.fn().mockReturnValue({ where: updateWhere4, execute });
    const setUpdate = vi.fn().mockReturnValue({ where: updateWhere5 });
    const updateTable = vi.fn().mockReturnValue({ set: setUpdate });

    const distinctWhere3 = vi.fn().mockReturnValue({ execute: vi.fn().mockResolvedValue([{ finding_type: "schema_missing_field" }]) });
    const distinctWhere2 = vi.fn().mockReturnValue({ where: distinctWhere3 });
    const distinctWhere1 = vi.fn().mockReturnValue({ where: distinctWhere2 });
    const distinct = vi.fn().mockReturnValue({ where: distinctWhere1 });

    const select = vi.fn().mockReturnValue({ distinct });
    const selectFrom = vi.fn().mockReturnValue({ select });

    const db = { insertInto: vi.fn(), selectFrom, updateTable };
    const ctx = {
      tenantId: "t1",
      db: db as never,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      usage: { record: vi.fn() },
      clients: {},
    };

    const result = await schemaValidationTask.steps[1]!.run(ctx as never, {
      pageResults: [{ url: "https://example.com/", issues: [] }],
      runId: "run-1",
    });

    expect(db.insertInto).not.toHaveBeenCalled();
    expect(result).toEqual({ written: 0 });
  });
});
