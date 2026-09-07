import { describe, it, expect, vi, beforeEach } from "vitest";
import { createLlmClient } from "./llm.js";
import * as fs from "node:fs/promises";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    writeFile: vi.fn().mockResolvedValue(undefined),
    unlink: vi.fn().mockResolvedValue(undefined),
  };
});

describe("LlmClient", () => {
  const mockFetch = vi.fn();
  const mockExecFile = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupMockFetch(content: string, ok = true, status = 200) {
    mockFetch.mockResolvedValueOnce({
      ok,
      status,
      text: async () => ok ? "" : "Error message",
      json: async () => ({
        content: [{ text: content }],
      }),
    } as unknown as Response);
  }

  it("returns content successfully if first attempt lints clean", async () => {
    setupMockFetch("Great AI text");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(1);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Great AI text");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockExecFile).toHaveBeenCalledTimes(1);
  });

  it("retries if first attempt fails lint, and succeeds on second", async () => {
    setupMockFetch("Bad AI text");
    setupMockFetch("Good AI text");
    mockExecFile.mockImplementationOnce((_cmd, _args, cb) => {
      cb(null, { stdout: "1 high-severity tell(s). Fix these first." });
    });
    mockExecFile.mockImplementationOnce((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(2);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Good AI text");
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockExecFile).toHaveBeenCalledTimes(2);
    const secondFetchCall = mockFetch.mock.calls[1];
    const body = JSON.parse(secondFetchCall[1].body);
    expect(body.messages[0].content).toContain("Previous attempt failed");
  });

  it("returns lintPassed=false if all attempts fail", async () => {
    setupMockFetch("Bad 1");
    setupMockFetch("Bad 2");
    setupMockFetch("Bad 3");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "1 high-severity tell(s). Fix these first.\nDetails..." });
    });
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
      maxAttempts: 3,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(3);
    expect(result.lintPassed).toBe(false);
    expect(result.content).toBe("Bad 3");
    expect(result.lintOutput).toContain("1 high-severity tell(s)");
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockExecFile).toHaveBeenCalledTimes(3);
  });

  it("throws clear error if Claude API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized API key",
    } as unknown as Response);
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "Anthropic API failed (401): Unauthorized API key"
    );
  });

  it("deletes temp file even if lint subprocess throws", async () => {
    setupMockFetch("Some text");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(new Error("Python not found"));
    });
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow("Python not found");
    expect(fs.unlink).toHaveBeenCalledTimes(1);
  });
});

describe("LlmClient - Groq provider", () => {
  const mockFetch = vi.fn();
  const mockExecFile = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setupMockFetch(content: string, ok = true, status = 200) {
    mockFetch.mockResolvedValueOnce({
      ok,
      status,
      text: async () => ok ? "" : "Error message",
      json: async () => ({
        choices: [{ message: { content } }],
      }),
    } as unknown as Response);
  }

  it("returns content successfully if first attempt lints clean", async () => {
    setupMockFetch("Great AI text from Groq");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      provider: "groq",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(1);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Great AI text from Groq");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockExecFile).toHaveBeenCalledTimes(1);
  });

  it("retries if first attempt fails lint, and succeeds on second", async () => {
    setupMockFetch("Bad AI text from Groq");
    setupMockFetch("Good AI text from Groq");
    mockExecFile.mockImplementationOnce((_cmd, _args, cb) => {
      cb(null, { stdout: "1 high-severity tell(s). Fix these first." });
    });
    mockExecFile.mockImplementationOnce((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      provider: "groq",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(2);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Good AI text from Groq");
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockExecFile).toHaveBeenCalledTimes(2);
    const secondFetchCall = mockFetch.mock.calls[1];
    const body = JSON.parse(secondFetchCall[1].body);
    expect(body.messages[0].content).toContain("Previous attempt failed");
  });

  it("returns lintPassed=false if all attempts fail", async () => {
    setupMockFetch("Bad 1 Groq");
    setupMockFetch("Bad 2 Groq");
    setupMockFetch("Bad 3 Groq");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "1 high-severity tell(s). Fix these first.\nDetails..." });
    });
    const client = createLlmClient("fake-key", {
      provider: "groq",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
      maxAttempts: 3,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(3);
    expect(result.lintPassed).toBe(false);
    expect(result.content).toBe("Bad 3 Groq");
    expect(result.lintOutput).toContain("1 high-severity tell(s)");
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockExecFile).toHaveBeenCalledTimes(3);
  });

  it("throws clear error if Groq API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized API key for Groq",
    } as unknown as Response);
    const client = createLlmClient("fake-key", {
      provider: "groq",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "Groq API failed (401): Unauthorized API key for Groq"
    );
  });

  it("deletes temp file even if lint subprocess throws", async () => {
    setupMockFetch("Some text from Groq");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(new Error("Python not found"));
    });
    const client = createLlmClient("fake-key", {
      provider: "groq",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow("Python not found");
    expect(fs.unlink).toHaveBeenCalledTimes(1);
  });
});
