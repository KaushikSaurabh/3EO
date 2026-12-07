import { describe, it, expect, vi } from "vitest";
import { composePromptBrief, directAnswerOptimizationTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("directAnswerOptimizationTask pure composition logic", () => {
  it("constructs a brief string from findings with strict rules", () => {
    const findings = [
      { finding_type: "schema_gap", severity: "warning", detail: { missing: "FAQPage" } }
    ];

    const brief = composePromptBrief(findings);

    expect(brief).toContain("Draft a direct-answer / FAQ content suggestion based on the following real issues and queries.");
    expect(brief).toContain("The output MUST include exactly one H2 section titled \"Frequently Asked Questions\"");
    expect(brief).toContain("each question MUST be an H3, starting with \"Q: \"");
    expect(brief).toContain("Each answer must be 30-50 words.");
    expect(brief).toContain("Do NOT use an em-dash");
    expect(brief).toContain("delve, tapestry, testament to"); // Checking banned vocab inclusion
    expect(brief).toContain("[WARNING] schema_gap: {\"missing\":\"FAQPage\"}");
  });

  it("handles empty arrays gracefully with a fallback instruction", () => {
    const brief = composePromptBrief([]);
    expect(brief).toContain("No recent findings to base questions on. Please output an empty FAQ structure.");
  });
});

describe("directAnswerOptimizationTask 'draft' step", () => {
  const step = directAnswerOptimizationTask.steps.find((s) => s.name === "draft");

  it("throws clear error when llm client is missing", async () => {
    const mockCtx = {
      tenantId: "tenant-123",
      clients: {}, // Missing llm
    } as unknown as StepContext;

    await expect(
      step!.run(mockCtx, { prompt: "test", runId: "r-1", periodStart: "2026-01-01", periodEnd: "2026-01-31" })
    ).rejects.toThrow("direct-answer-optimization: llm client is not configured on ctx.clients.llm");
  });

  it("inserts 'pending_review' when lintPassed is true", async () => {
    const mockDraftResult = {
      content: "Drafted FAQ",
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

    expect(mockCtx.clients.llm!.draftWithLintGate).toHaveBeenCalledWith(expect.stringContaining("House style (hard rules"), undefined, { profile: "structured" });
    expect(vi.mocked(mockCtx.clients.llm!.draftWithLintGate).mock.calls[0]![0]).toContain("test");
    expect(insertIntoFn).toHaveBeenCalledWith("artifacts");
    expect(valuesFn).toHaveBeenCalledWith(expect.objectContaining({
      kind: "direct_answer_suggestions",
      content: "Drafted FAQ",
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
      content: "Bad FAQ draft",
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
      kind: "direct_answer_suggestions",
      content: "Bad FAQ draft",
      status: "lint_failed",
      attempt_count: 3,
      lint_output: "Lint error on line 4",
    }));

    expect(res).toEqual({ artifactId: "artifact-2", status: "lint_failed", attempt_count: 3 });
  });
});
