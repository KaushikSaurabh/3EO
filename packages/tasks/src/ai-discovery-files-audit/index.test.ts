import { describe, it, expect, vi, beforeEach } from "vitest";
import { aiDiscoveryFilesAuditTask, AI_DISCOVERY_FILES } from "./index.js";
import type { StepContext } from "../types.js";

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

const mockDb = {
  insertInto: vi.fn().mockReturnThis(),
  values: vi.fn().mockReturnThis(),
  execute: vi.fn(),
};

const mockCtx = {
  tenantId: "test-tenant",
  logger: mockLogger,
  db: mockDb,
} as unknown as StepContext;

describe("aiDiscoveryFilesAuditTask", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
  });

  const fetchStep = aiDiscoveryFilesAuditTask.steps[0]!;
  const writeStep = aiDiscoveryFilesAuditTask.steps[1]!;

  it("fetch step: handles all present and valid files", async () => {
    const mockFetch = vi.mocked(global.fetch);
    mockFetch.mockImplementation(async (url) => {
      const urlStr = url.toString();
      if (urlStr.endsWith(".json")) {
        return new Response('{"valid": true}', { status: 200 });
      }
      return new Response("content", { status: 200 });
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(result.results).toHaveLength(16);
    expect(result.results.every((r: any) => r.status === "present")).toBe(true);
  });

  it("fetch step: normalizes trailing slash", async () => {
    const mockFetch = vi.mocked(global.fetch);
    mockFetch.mockResolvedValue(new Response("content", { status: 200 }));

    await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com/",
      runId: "run-1",
    });

    expect(mockFetch).toHaveBeenCalledWith("https://example.com/llms.txt");
  });

  it("fetch step: handles missing files", async () => {
    const mockFetch = vi.mocked(global.fetch);
    mockFetch.mockResolvedValue(new Response("not found", { status: 404 }));

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(result.results).toHaveLength(16);
    expect(result.results.every((r: any) => r.status === "missing")).toBe(true);
  });

  it("fetch step: handles malformed json", async () => {
    const mockFetch = vi.mocked(global.fetch);
    mockFetch.mockImplementation(async (url) => {
      const urlStr = url.toString();
      if (urlStr.endsWith(".json")) {
        return new Response("not json", { status: 200 });
      }
      return new Response("content", { status: 200 });
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    const jsonResults = result.results.filter((r: any) => r.path.endsWith(".json"));
    expect(jsonResults.every((r: any) => r.status === "malformed_json")).toBe(true);
    
    const txtResults = result.results.filter((r: any) => !r.path.endsWith(".json"));
    expect(txtResults.every((r: any) => r.status === "present")).toBe(true);
  });

  it("fetch step: handles fetch failure", async () => {
    const mockFetch = vi.mocked(global.fetch);
    mockFetch.mockRejectedValue(new Error("network error"));

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(result.results).toHaveLength(16);
    expect(result.results.every((r: any) => r.status === "fetch_failed")).toBe(true);
  });

  it("write step: writes zero findings for clean results", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: AI_DISCOVERY_FILES.map((path) => ({
        path,
        url: `https://example.com${path}`,
        status: "present" as const,
      })),
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 0 });
    expect(mockDb.insertInto).not.toHaveBeenCalled();
  });

  it("write step: writes missing files as warnings", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: [
        { path: "/llms.txt", url: "https://example.com/llms.txt", status: "missing" as const },
      ],
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 1 });
    expect(mockDb.insertInto).toHaveBeenCalledWith("findings");
    const valuesCall = mockDb.values as any;
    const inserted = valuesCall.mock.calls[0][0];
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "ai_discovery_file_missing",
      severity: "warning",
      entity_url: "https://example.com/llms.txt",
    });
    const parsedDetail = JSON.parse(inserted[0].detail);
    expect(parsedDetail.message).toContain("/llms.txt");
  });

  it("write step: writes malformed json as errors", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: [
        { path: "/ai-agents.json", url: "https://example.com/ai-agents.json", status: "malformed_json" as const },
      ],
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 1 });
    expect(mockDb.insertInto).toHaveBeenCalledWith("findings");
    const valuesCall = mockDb.values as any;
    const inserted = valuesCall.mock.calls[0][0];
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "ai_discovery_file_malformed",
      severity: "error",
      entity_url: "https://example.com/ai-agents.json",
    });
  });

  it("write step: writes fetch failures as single aggregate error", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: [
        { path: "/llms.txt", url: "https://example.com/llms.txt", status: "fetch_failed" as const },
        { path: "/identity.json", url: "https://example.com/identity.json", status: "fetch_failed" as const },
      ],
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 1 });
    expect(mockDb.insertInto).toHaveBeenCalledWith("findings");
    const valuesCall = mockDb.values as any;
    const inserted = valuesCall.mock.calls[0][0];
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "fetch_failed",
      severity: "error",
      entity_url: "https://example.com", // Aggregate uses baseUrl
    });
    const parsedDetail = JSON.parse(inserted[0].detail);
    expect(parsedDetail.message).toContain("/llms.txt");
    expect(parsedDetail.message).toContain("/identity.json");
  });
});
