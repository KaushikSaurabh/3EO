import { describe, it, expect, vi, beforeEach } from "vitest";
import { aiCitationSetupSuggestionTask } from "./index.js";
import type { StepContext } from "../types.js";
import * as integrations from "@3eo/integrations";

vi.mock("@3eo/integrations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@3eo/integrations")>();
  return {
    ...actual,
    getWebsiteExcerpt: vi.fn().mockResolvedValue("Excerpt of the site"),
  };
});

describe("ai-citation-setup-suggestion", () => {
  const step = aiCitationSetupSuggestionTask.steps[0];
  const executeTakeFirst = vi.fn().mockResolvedValue(undefined);
  const returning = vi.fn().mockReturnValue({ executeTakeFirst: vi.fn().mockResolvedValue({ id: "id-1" }) });
  const execute = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn().mockReturnValue({ returning, execute });
  const insertInto = vi.fn().mockReturnValue({ values });

  const resolveWhere5 = vi.fn().mockReturnValue({ execute });
  const resolveWhere4 = vi.fn().mockReturnValue({ where: resolveWhere5, execute });
  const resolveWhere3 = vi.fn().mockReturnValue({ where: resolveWhere4, execute });
  const resolveWhere2 = vi.fn().mockReturnValue({ where: resolveWhere3, execute });
  const resolveWhere1 = vi.fn().mockReturnValue({ where: resolveWhere2, execute });
  const setResolved = vi.fn().mockReturnValue({ where: resolveWhere1 });

  const updateTable = vi.fn((table) => { return { set: table === "findings" ? setResolved : vi.fn() } });


  const where5 = vi.fn().mockReturnValue({ executeTakeFirst });
  const where4 = vi.fn().mockReturnValue({ where: where5 });
  const where3 = vi.fn().mockReturnValue({ where: where4 });
  const where2 = vi.fn().mockReturnValue({ where: where3 });
  const where1 = vi.fn().mockReturnValue({ where: where2 });
  const select = vi.fn().mockReturnValue({ where: where1 });
  const selectFrom = vi.fn().mockReturnValue({ select });

  const dbMock = {
    insertInto,
    selectFrom,
    updateTable,
    values,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws if LLM client is missing", async () => {
    const ctx = { clients: {} } as unknown as StepContext;
    await expect(step.run(ctx, { baseUrl: "example.com", runId: "r" })).rejects.toThrow("llm client is not configured");
  });

  it("calls getWebsiteExcerpt and LLM, then writes finding", async () => {
    const llmMock = {
      draftWithLintGate: vi.fn().mockResolvedValue({
        content: JSON.stringify({
          brandName: "Example Inc",
          additionalDomains: [],
          aliases: ["Example"],
          competitors: [{ name: "Comp", domains: ["comp.com"], aliases: [] }],
          suggestedPrompts: [{ prompt: "best example", tags: ["A Tag"] }],
          nicheQueries: [
            { query: "how to do example thing", intent: "informational" },
            { query: "buy example product", intent: "commercial" },
            { query: "example vs comp", intent: "comparison" },
            { query: "invalid query without intent" }, // Intent defaults to informational
            { intent: "commercial" } // Missing query, dropped
          ]
        })
      })
    };

    const ctx = {
      tenantId: "t-1",
      taskId: "ai-citation-setup-suggestion",
      clients: { llm: llmMock },
      logger: { info: vi.fn() },
      db: dbMock
    } as unknown as StepContext;

    const res = await step.run(ctx, { baseUrl: "example.com", runId: "r-1" });

    expect(integrations.getWebsiteExcerpt).toHaveBeenCalledWith("example.com");
    expect(llmMock.draftWithLintGate).toHaveBeenCalled();
    expect(dbMock.insertInto).toHaveBeenCalledWith("findings");
    expect(dbMock.values).toHaveBeenCalledWith(expect.objectContaining({
      finding_type: "ai_citation_setup_suggestion",
      entity_url: "example.com"
    }));

    expect(res.suggestion).toBeDefined();
    expect(res.suggestion.brandName).toBe("Example Inc");
    expect(res.suggestion.suggestedPrompts[0].tags).toEqual(["a-tag"]); // kebab cased

    // Check niche queries
    expect(res.suggestion.nicheQueries).toBeDefined();
    expect(res.suggestion.nicheQueries).toHaveLength(4); // the one missing 'query' should be dropped
    expect(res.suggestion.nicheQueries[0]).toEqual({ query: "how to do example thing", intent: "informational" });
    expect(res.suggestion.nicheQueries[3]).toEqual({ query: "invalid query without intent", intent: "informational" });
  });
});
