import { describe, it, expect, vi, beforeEach } from "vitest";
import { schemaGenerationTask } from "./index.js";


const mockDb = {
  selectFrom: vi.fn(),
  insertInto: vi.fn(),
};

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

const mockHtmlFetcher = {
  fetchHtml: vi.fn(),
};

const mockLlmClient = {
  draftWithLintGate: vi.fn(),
};

const defaultCtx = {
  tenantId: "tenant-1",
  taskId: "schema-generation",
  runId: "run-1",
  db: mockDb as any,
  logger: mockLogger as any,
  clients: {
    htmlFetcher: mockHtmlFetcher as any,
    llm: mockLlmClient as any,
  },
  usage: { record: vi.fn() } as any,
};

describe("schemaGenerationTask", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("step: gather", () => {
    it("should return empty pages if no unresolved findings", async () => {
      mockDb.selectFrom.mockReturnValue({
        where: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue([]),
      } as any);

      const gatherStep = schemaGenerationTask.steps.find((s) => s.name === "gather")!;
      const result = await gatherStep.run(defaultCtx, { baseUrl: "https://example.com", runId: "run-1" });

      expect(result.pages).toEqual([]);
      expect(mockLogger.info).toHaveBeenCalledWith("schema-generation: no unresolved schema-validation findings found");
    });

    it("should group findings by entity_url and fetch HTML", async () => {
      mockDb.selectFrom.mockReturnValue({
        where: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue([
          { id: "1", entity_url: "https://example.com/page1", finding_type: "schema_missing_type", severity: "error", detail: "{}" },
          { id: "2", entity_url: "https://example.com/page1", finding_type: "schema_missing_field", severity: "warning", detail: "{}" },
          { id: "3", entity_url: "https://example.com/page2", finding_type: "schema_missing_type", severity: "error", detail: "{}" },
        ]),
      } as any);

      mockHtmlFetcher.fetchHtml.mockResolvedValue("<html><body>test</body></html>");

      const gatherStep = schemaGenerationTask.steps.find((s) => s.name === "gather")!;
      const result = await gatherStep.run(defaultCtx, { baseUrl: "https://example.com", runId: "run-1" });

      expect(result.pages).toHaveLength(2);
      expect(result.pages[0].url).toBe("https://example.com/page1");
      expect(result.pages[0].html).toBe("<html><body>test</body></html>");
      expect(result.pages[0].findings).toHaveLength(2);
      expect(result.pages[1].url).toBe("https://example.com/page2");
      expect(mockHtmlFetcher.fetchHtml).toHaveBeenCalledTimes(2);
    });
  });

  describe("step: generate", () => {
    beforeEach(() => {
      // buildStyleContext's two artifacts lookups - no prior approved/
      // lint_failed history for this tenant+kind yet in these tests. Reset
      // explicitly rather than rely on the "gather" tests' own
      // mockReturnValue not leaking through - clearAllMocks() only clears
      // call history, not implementations already set via mockReturnValue.
      mockDb.selectFrom = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        execute: vi.fn().mockResolvedValue([]),
      });
    });

    it("should write a pending_review artifact if LLM passes and self-check passes", async () => {
      const validJsonLd = `{ "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{ "@type": "Question", "name": "Q1?", "acceptedAnswer": { "@type": "Answer", "text": "A1" } }] }`;
      mockLlmClient.draftWithLintGate.mockResolvedValue({
        content: validJsonLd,
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      });

      const insertIntoMock = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          execute: vi.fn().mockResolvedValue({}),
        }),
      });
      mockDb.insertInto = insertIntoMock;

      const generateStep = schemaGenerationTask.steps.find((s) => s.name === "generate")!;
      await generateStep.run(defaultCtx, {
        runId: "run-1",
        pages: [{ url: "https://example.com", html: "<html></html>", findings: [] }],
      });

      expect(insertIntoMock).toHaveBeenCalledWith("artifacts");
      const valuesCall = insertIntoMock().values.mock.calls[0][0];
      expect(valuesCall.status).toBe("pending_review");
      expect(valuesCall.content).toBe(validJsonLd);
      expect(valuesCall.kind).toBe("schema_json");
    });

    it("should write a lint_failed artifact if self-check fails", async () => {
      const invalidJsonLd = `{ "@context": "https://schema.org", "@type": "FAQPage" }`; // missing mainEntity
      mockLlmClient.draftWithLintGate.mockResolvedValue({
        content: invalidJsonLd,
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      });

      const insertIntoMock = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          execute: vi.fn().mockResolvedValue({}),
        }),
      });
      mockDb.insertInto = insertIntoMock;

      const generateStep = schemaGenerationTask.steps.find((s) => s.name === "generate")!;
      await generateStep.run(defaultCtx, {
        runId: "run-1",
        pages: [{ url: "https://example.com", html: "<html></html>", findings: [] }],
      });

      const valuesCall = insertIntoMock().values.mock.calls[0][0];
      expect(valuesCall.status).toBe("lint_failed");
      expect(valuesCall.lint_output).toContain("Self-check errors:");
    });

    it("should process multiple pages and write one artifact per page", async () => {
      mockLlmClient.draftWithLintGate.mockResolvedValue({
        content: `{"@context": "https://schema.org", "@type": "WebPage", "name": "Test"}`,
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      });

      const insertIntoMock = vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          execute: vi.fn().mockResolvedValue({}),
        }),
      });
      mockDb.insertInto = insertIntoMock;

      const generateStep = schemaGenerationTask.steps.find((s) => s.name === "generate")!;
      const result = await generateStep.run(defaultCtx, {
        runId: "run-1",
        pages: [
          { url: "https://example.com/1", html: "<html></html>", findings: [] },
          { url: "https://example.com/2", html: "<html></html>", findings: [] },
        ],
      });

      expect(result.written).toBe(2);
      expect(insertIntoMock().values).toHaveBeenCalledTimes(2);
    });
  });
});
