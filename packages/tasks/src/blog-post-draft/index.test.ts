import { describe, it, expect, vi } from "vitest";
import { composePromptBrief, blogPostDraftTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("blogPostDraftTask pure composition logic", () => {
  it("constructs a brief string from findings, metrics, and top queries", () => {
    const findings = [
      { finding_type: "missing_alt", severity: "warning", detail: { src: "image.png" } }
    ];
    const metrics = [
      { metric_key: "gsc_clicks", value: "100", period_date: "2026-08-30" }
    ];
    const topQueries = [
      { query: "what is technical seo", clicks: 50 }
    ];

    const brief = composePromptBrief(findings, metrics, topQueries);

    expect(brief).toContain("Context for Blog Post Draft:");
    expect(brief).toContain("[WARNING] missing_alt:");
    expect(brief).toContain("image.png");
    expect(brief).toContain("gsc_clicks (2026-08-30): 100");
    expect(brief).toContain("Real GSC Top Queries (For FAQ sourcing):");
    expect(brief).toContain('"what is technical seo" (50 clicks)');
    expect(brief).toContain("Please draft a technical SEO");
    expect(brief).toContain("Keystatic schema");
  });

  it("handles empty arrays gracefully", () => {
    const brief = composePromptBrief([], [], []);
    expect(brief).not.toContain("Recent Findings:");
    expect(brief).not.toContain("Recent Metrics:");
    expect(brief).not.toContain("Real GSC Top Queries (For FAQ sourcing):");
    expect(brief).toContain("Please draft a technical SEO");
  });
});

describe("blogPostDraftTask 'gather' step", () => {
  const step = blogPostDraftTask.steps.find((s) => s.name === "gather");

  it("fetches top queries if GSC client is configured and tenant property exists", async () => {
    const findings = [{ finding_type: "x", severity: "y", detail: {} }];
    const metrics = [{ metric_key: "k", value: 1, period_date: "2026-01-01" }];

    const db = {
      selectFrom: vi.fn().mockImplementation((table) => {
        if (table === "findings") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue(findings) };
        } else if (table === "metrics") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue(metrics) };
        } else if (table === "tenant_properties") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), executeTakeFirst: vi.fn().mockResolvedValue({ property_id: "sc-domain:example.com" }) };
        }
      })
    };

    const fetchTopQueries = vi.fn().mockResolvedValue([
      { query: "query1", clicks: 10, impressions: 100, ctr: 0.1, position: 5 }
    ]);

    const mockCtx = {
      tenantId: "tenant-123",
      db,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clients: {
        gsc: { fetchTopQueries }
      }
    } as unknown as StepContext;

    const res = await step!.run(mockCtx, { runId: "r-1", periodStart: "2026-01-01", periodEnd: "2026-01-31" });

    expect(fetchTopQueries).toHaveBeenCalledWith("sc-domain:example.com", { startDate: "2026-01-01", endDate: "2026-01-31" }, 10);
    expect(res.prompt).toContain('"query1" (10 clicks)');
    // topQueries must thread through to the draft step, which uses it to
    // build allowedFaqQuestions for the no-fabrication check - not just
    // baked into the prompt text.
    expect(res.topQueries).toEqual([{ query: "query1", clicks: 10 }]);
  });

  it("proceeds without top queries if fetch fails", async () => {
    const db = {
      selectFrom: vi.fn().mockImplementation((table) => {
        if (table === "findings") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue([]) };
        } else if (table === "metrics") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), execute: vi.fn().mockResolvedValue([]) };
        } else if (table === "tenant_properties") {
          return { where: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), executeTakeFirst: vi.fn().mockResolvedValue({ property_id: "sc-domain:example.com" }) };
        }
      })
    };

    const fetchTopQueries = vi.fn().mockRejectedValue(new Error("API failure"));

    const mockCtx = {
      tenantId: "tenant-123",
      db,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clients: {
        gsc: { fetchTopQueries }
      }
    } as unknown as StepContext;

    const res = await step!.run(mockCtx, { runId: "r-1", periodStart: "2026-01-01", periodEnd: "2026-01-31" });

    expect(fetchTopQueries).toHaveBeenCalled();
    expect(mockCtx.logger.warn).toHaveBeenCalledWith("blog-post-draft: failed to fetch top queries for FAQ", expect.any(Object));
    expect(res.prompt).not.toContain("Real GSC Top Queries (For FAQ sourcing):");
  });
});

describe("blogPostDraftTask 'draft' step", () => {
  const step = blogPostDraftTask.steps.find((s) => s.name === "draft");

  it("throws clear error when llm client is missing", async () => {
    const mockCtx = {
      tenantId: "tenant-123",
      clients: {}, // Missing llm
    } as unknown as StepContext;

    await expect(
      step!.run(mockCtx, { prompt: "test", runId: "r-1", periodStart: "2026-01-01", periodEnd: "2026-01-31" })
    ).rejects.toThrow("blog-post-draft: llm client is not configured on ctx.clients.llm");
  });

  it("inserts 'pending_review' when lintPassed is true", async () => {
    const mockDraftResult = {
      content: "Drafted post",
      attempts: 2,
      lintPassed: true,
      lintOutput: "Lint ok",
    };

    const returningAllExec = vi.fn().mockResolvedValue({ id: "artifact-1" });
    const valuesFn = vi.fn().mockReturnValue({ returningAll: () => ({ executeTakeFirstOrThrow: returningAllExec }) });
    const insertIntoFn = vi.fn().mockReturnValue({ values: valuesFn });

    const mockCtx = {
      tenantId: "tenant-123",
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clients: {
        llm: {
          draftWithLintGate: vi.fn().mockResolvedValue(mockDraftResult),
        },
      },
      db: {
        insertInto: insertIntoFn,
        // buildStyleContext's two artifacts lookups - no prior approved/
        // lint_failed history for this tenant+kind yet in these tests.
        selectFrom: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          orderBy: vi.fn().mockReturnThis(),
          limit: vi.fn().mockReturnThis(),
          execute: vi.fn().mockResolvedValue([]),
        }),
      },
    } as unknown as StepContext;

    const res = await step!.run(mockCtx, {
      prompt: "test",
      topQueries: [{ query: "what is technical seo", clicks: 50 }],
      runId: "r-1",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
    });

    expect(mockCtx.clients.llm!.draftWithLintGate).toHaveBeenCalledWith("test", undefined, {
      checkArticleStructure: true,
      allowedFaqQuestions: ["what is technical seo"],
    });
    expect(insertIntoFn).toHaveBeenCalledWith("artifacts");
    expect(valuesFn).toHaveBeenCalledWith(expect.objectContaining({
      kind: "blog_post_draft",
      content: "Drafted post",
      status: "pending_review",
      attempt_count: 2,
      lint_output: "Lint ok",
      period_start: "2026-01-01",
      period_end: "2026-01-31",
      storage_ref: "inline",
      run_id: "r-1",
      tenant_id: "tenant-123",
    }));

    expect(res).toEqual({ artifactId: "artifact-1", status: "pending_review", attempt_count: 2 });
  });

  it("inserts 'lint_failed' and keeps content/output when lintPassed is false", async () => {
    const mockDraftResult = {
      content: "Bad draft",
      attempts: 3,
      lintPassed: false,
      lintOutput: "Lint error on line 4",
    };

    const returningAllExec = vi.fn().mockResolvedValue({ id: "artifact-2" });
    const valuesFn = vi.fn().mockReturnValue({ returningAll: () => ({ executeTakeFirstOrThrow: returningAllExec }) });
    const insertIntoFn = vi.fn().mockReturnValue({ values: valuesFn });

    const mockCtx = {
      tenantId: "tenant-123",
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      clients: {
        llm: {
          draftWithLintGate: vi.fn().mockResolvedValue(mockDraftResult),
        },
      },
      db: {
        insertInto: insertIntoFn,
        // buildStyleContext's two artifacts lookups - no prior approved/
        // lint_failed history for this tenant+kind yet in these tests.
        selectFrom: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          orderBy: vi.fn().mockReturnThis(),
          limit: vi.fn().mockReturnThis(),
          execute: vi.fn().mockResolvedValue([]),
        }),
      },
    } as unknown as StepContext;

    const res = await step!.run(mockCtx, {
      prompt: "test 2",
      topQueries: [],
      runId: "r-2",
      periodStart: "2026-02-01",
      periodEnd: "2026-02-28",
    });

    expect(valuesFn).toHaveBeenCalledWith(expect.objectContaining({
      kind: "blog_post_draft",
      content: "Bad draft",
      status: "lint_failed",
      attempt_count: 3,
      lint_output: "Lint error on line 4",
    }));

    expect(res).toEqual({ artifactId: "artifact-2", status: "lint_failed", attempt_count: 3 });
  });
});
