import { describe, it, expect, vi } from "vitest";
import { composePromptBrief, onPageContentHealthTask } from "./index.js";
import type { StepContext } from "../types.js";

describe("onPageContentHealthTask pure composition logic", () => {
  it("constructs a brief string from findings and metrics", () => {
    const findings = [
      { finding_type: "missing_alt", severity: "warning", detail: { src: "image.png" } }
    ];
    const metrics = [
      { metric_key: "gsc_clicks", value: "100", period_date: "2026-08-30" }
    ];

    const brief = composePromptBrief(findings, metrics);

    expect(brief).toContain("Context for On-Page Content Health Triage:");
    expect(brief).toContain("[WARNING] missing_alt:");
    expect(brief).toContain("image.png");
    expect(brief).toContain("gsc_clicks (2026-08-30): 100");
    expect(brief).toContain("Please provide a content-health TRIAGE based on the findings and metrics above.");
    expect(brief).toContain("BLUF (Bottom Line Up Front) density");
    expect(brief).toContain("0-100 scale");
    expect(brief).toContain("tl;dr");
    expect(brief).toContain("NON-NEGOTIABLE CONTENT STANDARDS:");
    expect(brief).toContain("No em-dash (—) anywhere");
  });

  it("handles empty arrays gracefully", () => {
    const brief = composePromptBrief([], []);
    expect(brief).not.toContain("Recent Findings:");
    expect(brief).not.toContain("Recent Metrics:");
    expect(brief).toContain("Please provide a content-health TRIAGE based on the findings and metrics above.");
  });
});

describe("onPageContentHealthTask 'gather' step", () => {
  const step = onPageContentHealthTask.steps.find((s) => s.name === "gather");

  it("gathers findings and metrics and returns a prompt", async () => {
    const mockFindingsExec = vi.fn().mockResolvedValue([
      { finding_type: "missing_h1", severity: "error", detail: { src: "a" } }
    ]);
    const mockFindingsLimit = vi.fn().mockReturnValue({ execute: mockFindingsExec });
    const mockFindingsSelect = vi.fn().mockReturnValue({ limit: mockFindingsLimit });
    const mockFindingsWhere2 = vi.fn().mockReturnValue({ select: mockFindingsSelect });
    const mockFindingsWhere1 = vi.fn().mockReturnValue({ where: mockFindingsWhere2 });

    const mockMetricsExec = vi.fn().mockResolvedValue([
      { metric_key: "psi_score", value: "80", period_date: "2026-01-01" }
    ]);
    const mockMetricsLimit = vi.fn().mockReturnValue({ execute: mockMetricsExec });
    const mockMetricsSelect = vi.fn().mockReturnValue({ limit: mockMetricsLimit });
    const mockMetricsWhere3 = vi.fn().mockReturnValue({ select: mockMetricsSelect });
    const mockMetricsWhere2 = vi.fn().mockReturnValue({ where: mockMetricsWhere3 });
    const mockMetricsWhere1 = vi.fn().mockReturnValue({ where: mockMetricsWhere2 });

    const selectFromFn = vi.fn((table: string) => {
      if (table === "findings") {
        return { where: mockFindingsWhere1 };
      } else if (table === "metrics") {
        return { where: mockMetricsWhere1 };
      }
      return {};
    });

    const mockCtx = {
      tenantId: "tenant-123",
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      db: {
        selectFrom: selectFromFn,
      },
    } as unknown as StepContext;

    const res = await step!.run(mockCtx, {
      runId: "r-1",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
    });

    expect(selectFromFn).toHaveBeenCalledWith("findings");
    expect(selectFromFn).toHaveBeenCalledWith("metrics");
    expect(res.prompt).toContain("missing_h1");
    expect(res.prompt).toContain("psi_score (2026-01-01): 80");
    expect(res.runId).toBe("r-1");
  });
});

describe("onPageContentHealthTask 'triage' step", () => {
  const step = onPageContentHealthTask.steps.find((s) => s.name === "triage");

  it("throws clear error when llm client is missing", async () => {
    const mockCtx = {
      tenantId: "tenant-123",
      clients: {}, // Missing llm
    } as unknown as StepContext;

    await expect(
      step!.run(mockCtx, { prompt: "test", runId: "r-1", periodStart: "2026-01-01", periodEnd: "2026-01-31" })
    ).rejects.toThrow("on-page-content-health: llm client is not configured on ctx.clients.llm");
  });

  it("inserts 'pending_review' when lintPassed is true", async () => {
    const mockDraftResult = {
      content: "Triage content",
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
      kind: "content_health_triage",
      content: "Triage content",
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
      content: "Bad triage",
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
      kind: "content_health_triage",
      content: "Bad triage",
      status: "lint_failed",
      attempt_count: 3,
      lint_output: "Lint error on line 4",
    }));

    expect(res).toEqual({ artifactId: "artifact-2", status: "lint_failed", attempt_count: 3 });
  });
});
