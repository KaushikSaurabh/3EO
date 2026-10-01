import { describe, it, expect, vi, beforeEach } from "vitest";
import { aiDiscoveryFilesAuditTask, AI_DISCOVERY_FILES } from "./index.js";
import type { StepContext } from "../types.js";
import * as integrations from "@3eo/integrations";

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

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
const select = vi.fn().mockReturnValue({ where: selectWhere1 });
const selectFrom = vi.fn().mockReturnValue({ select });

const mockDb = {
  insertInto,
  selectFrom,
  updateTable,
  values
};

const mockCtx = {
  tenantId: "test-tenant",
  logger: mockLogger,
  db: mockDb,
} as unknown as StepContext;

describe("aiDiscoveryFilesAuditTask", () => {
  let mockFetchWithSsrfValidation: any;

  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    mockFetchWithSsrfValidation = vi.spyOn(integrations, 'fetchWithSsrfValidation');
  });

  const fetchStep = aiDiscoveryFilesAuditTask.steps[0]!;
  const writeStep = aiDiscoveryFilesAuditTask.steps[1]!;

  it("fetch step: handles all present and valid files", async () => {
    mockFetchWithSsrfValidation.mockImplementation(async (url: string) => {
      if (url.endsWith(".json")) {
        return { response: new Response('{"valid": true}', { status: 200 }) };
      }
      return { response: new Response("this is a long enough content string to pass the sanity check for llms.txt files", { status: 200 }) };
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(result.results).toHaveLength(16);
    expect(result.results.every((r: any) => r.status === "present")).toBe(true);
  });

  it("fetch step: normalizes trailing slash", async () => {
    mockFetchWithSsrfValidation.mockResolvedValue({
      response: new Response("this is a long enough content string to pass the sanity check for llms.txt files", { status: 200 })
    });

    await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com/",
      runId: "run-1",
    });

    expect(mockFetchWithSsrfValidation).toHaveBeenCalledWith(
      "https://example.com/llms.txt",
      expect.any(String),
      expect.any(String),
      expect.any(Object),
      expect.any(Function)
    );
  });

  it("fetch step: handles missing files", async () => {
    mockFetchWithSsrfValidation.mockResolvedValue({
      response: new Response("not found", { status: 404 })
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    expect(result.results).toHaveLength(16);
    expect(result.results.every((r: any) => r.status === "missing")).toBe(true);
  });

  it("fetch step: handles empty or implausible llms.txt", async () => {
    mockFetchWithSsrfValidation.mockImplementation(async (url: string) => {
      if (url.endsWith("/llms.txt") || url.endsWith("/llms-full.txt")) {
        return { response: new Response("too short", { status: 200 }) }; // length 9 < 50
      }
      if (url.endsWith(".json")) {
        return { response: new Response('{"valid": true}', { status: 200 }) };
      }
      return { response: new Response("this is a sufficiently long string so that it will pass any checks that look for minimum character length content and not be marked implausible", { status: 200 }) };
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    const llmsFiles = result.results.filter((r: any) => r.path === "/llms.txt" || r.path === "/llms-full.txt");
    expect(llmsFiles).toHaveLength(2);
    expect(llmsFiles.every((r: any) => r.status === "empty_or_implausible")).toBe(true);
  });

  it("fetch step: handles html content-type as implausible for llms.txt", async () => {
    mockFetchWithSsrfValidation.mockImplementation(async (url: string) => {
      if (url.endsWith("/llms.txt") || url.endsWith("/llms-full.txt")) {
        // Return a long string but with text/html content-type (simulating a soft 404/redirect)
        return {
          response: new Response("this is a sufficiently long string so that it would otherwise pass length checks but it is html", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" }
          })
        };
      }
      if (url.endsWith(".json")) {
        return { response: new Response('{"valid": true}', { status: 200 }) };
      }
      return { response: new Response("this is a sufficiently long string", { status: 200 }) };
    });

    const result = await fetchStep.run(mockCtx, {
      baseUrl: "https://example.com",
      runId: "run-1",
    });

    const llmsFiles = result.results.filter((r: any) => r.path === "/llms.txt" || r.path === "/llms-full.txt");
    expect(llmsFiles).toHaveLength(2);
    expect(llmsFiles.every((r: any) => r.status === "empty_or_implausible")).toBe(true);
  });

  it("fetch step: handles malformed json", async () => {
    mockFetchWithSsrfValidation.mockImplementation(async (url: string) => {
      if (url.endsWith(".json")) {
        return { response: new Response("not json", { status: 200 }) };
      }
      return { response: new Response("this is a long enough content string to pass the sanity check for llms.txt files", { status: 200 }) };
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
    mockFetchWithSsrfValidation.mockRejectedValue(new Error("network error"));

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

  it("write step: writes missing files as warnings (except llms.txt which is medium)", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: [
        { path: "/llms.txt", url: "https://example.com/llms.txt", status: "missing" as const },
        { path: "/ai-agents.json", url: "https://example.com/ai-agents.json", status: "missing" as const },
      ],
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 2 });
    expect(mockDb.insertInto).toHaveBeenCalledWith("findings");
        expect(values).toHaveBeenCalledWith(expect.objectContaining({ entity_url: "https://example.com/llms.txt" }));
    const llmsResult = mockDb.values.mock.calls.find((call: any) => call[0]?.entity_url === "https://example.com/llms.txt")?.[0];
    expect(llmsResult).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "ai_discovery_file_missing",
      severity: "medium",
    });

    const otherResult = mockDb.values.mock.calls.find((call: any) => call[0]?.entity_url === "https://example.com/ai-agents.json")?.[0];
    expect(otherResult).toMatchObject({
      severity: "warning",
    });
  });

  it("write step: writes empty_or_implausible as medium severity", async () => {
    const input = {
      baseUrl: "https://example.com",
      runId: "run-1",
      results: [
        { path: "/llms.txt", url: "https://example.com/llms.txt", status: "empty_or_implausible" as const },
      ],
    };

    const res = await writeStep.run(mockCtx, input);

    expect(res).toEqual({ findingsCount: 1 });
    expect(mockDb.insertInto).toHaveBeenCalledWith("findings");
        const inserted = mockDb.values.mock.calls[0][0];
    expect(inserted).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "ai_discovery_file_implausible",
      severity: "medium",
      entity_url: "https://example.com/llms.txt",
    });
    const parsedDetail = JSON.parse(inserted.detail);
    expect(parsedDetail.message).toContain("empty or implausible");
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
        const inserted = mockDb.values.mock.calls[0][0];
    expect(inserted).toMatchObject({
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
        const inserted = mockDb.values.mock.calls[0][0];
    expect(inserted).toMatchObject({
      tenant_id: "test-tenant",
      task_id: "ai-discovery-files-audit",
      run_id: "run-1",
      finding_type: "fetch_failed",
      severity: "error",
      entity_url: "https://example.com", // Aggregate uses baseUrl
    });
    const parsedDetail = JSON.parse(inserted.detail);
    expect(parsedDetail.message).toContain("/llms.txt");
    expect(parsedDetail.message).toContain("/identity.json");
  });
});
