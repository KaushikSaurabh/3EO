import { describe, it, expect, vi } from "vitest";
import { composePromptBrief, blogPostDraftTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("blogPostDraftTask pure composition logic", () => {
  it("constructs a brief string from findings and metrics", () => {
    const findings = [
      { finding_type: "missing_alt", severity: "warning", detail: { src: "image.png" } }
    ];
    const metrics = [
      { metric_key: "gsc_clicks", value: "100", period_date: "2026-08-30" }
    ];

    const brief = composePromptBrief(findings, metrics);

    expect(brief).toContain("Context for Blog Post Draft:");
    expect(brief).toContain("[WARNING] missing_alt:");
    expect(brief).toContain("image.png");
    expect(brief).toContain("gsc_clicks (2026-08-30): 100");
    expect(brief).toContain("Please draft a technical SEO");
  });

  it("handles empty arrays gracefully", () => {
    const brief = composePromptBrief([], []);
    expect(brief).not.toContain("Recent Findings:");
    expect(brief).not.toContain("Recent Metrics:");
    expect(brief).toContain("Please draft a technical SEO");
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
      runId: "r-1",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
    });

    expect(mockCtx.clients.llm!.draftWithLintGate).toHaveBeenCalledWith(expect.stringContaining("House style (hard rules"));
    const call = vi.mocked(mockCtx.clients.llm!.draftWithLintGate).mock.calls[0]!;
    expect(call[0]).toContain("test");
    // long-form prose keeps the full lint (incl. sentence-length variety): no relaxed profile
    expect(call).toHaveLength(1);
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
