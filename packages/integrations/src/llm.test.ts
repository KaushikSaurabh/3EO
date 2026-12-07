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

  it("lints with the prose profile by default and the structured profile when asked", async () => {
    const lintArgs: string[][] = [];
    mockExecFile.mockImplementation((_cmd, args, cb) => {
      lintArgs.push(args as string[]);
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", { fetchFn: mockFetch as typeof fetch, execFileFn: mockExecFile as any });

    setupMockFetch("Some text");
    await client.draftWithLintGate("Prompt");
    setupMockFetch("Some FAQ text");
    await client.draftWithLintGate("Prompt", undefined, { profile: "structured" });

    const profileOf = (args: string[]) => args[args.indexOf("--profile") + 1];
    expect(profileOf(lintArgs[0]!)).toBe("prose");
    expect(profileOf(lintArgs[1]!)).toBe("structured");
  });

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

  it("throws (does not return a fake lintPassed:false result) if every attempt returns an empty completion", async () => {
    setupMockFetch("");
    setupMockFetch("");
    setupMockFetch("");
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
      maxAttempts: 3,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "Anthropic: returned an empty completion on all 3 attempt(s)"
    );
    // Nothing to lint on an empty completion - the subprocess must never run.
    expect(mockExecFile).not.toHaveBeenCalled();
  });

  it("recovers and returns real content if a later attempt is non-empty after an earlier empty one", async () => {
    setupMockFetch("");
    setupMockFetch("Real content this time");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
      maxAttempts: 3,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Real content this time");
    expect(result.attempts).toBe(2);
    // Only the one real attempt should have reached the lint subprocess.
    expect(mockExecFile).toHaveBeenCalledTimes(1);
  });
});

describe("LlmClient - OpenAI provider", () => {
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
    setupMockFetch("Great AI text from OpenAI");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      provider: "openai",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(1);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Great AI text from OpenAI");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockExecFile).toHaveBeenCalledTimes(1);
    
    const fetchCall = mockFetch.mock.calls[0];
    const url = fetchCall[0];
    const options = fetchCall[1];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(options.headers).toEqual({
      "Authorization": "Bearer fake-key",
      "content-type": "application/json",
    });
    expect(JSON.parse(options.body)).toEqual({
      model: "gpt-6-astra",
      messages: [{ role: "user", content: "Prompt" }],
    });
  });

  it("throws clear error if OpenAI API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized API key for OpenAI",
    } as unknown as Response);
    const client = createLlmClient("fake-key", {
      provider: "openai",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "OpenAI API failed (401): Unauthorized API key for OpenAI"
    );
  });
});

describe("LlmClient - NVIDIA NIM provider", () => {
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
    setupMockFetch("Great AI text from NVIDIA NIM");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      provider: "nvidia",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(1);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Great AI text from NVIDIA NIM");

    const fetchCall = mockFetch.mock.calls[0];
    const url = fetchCall[0];
    const options = fetchCall[1];
    expect(url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect(options.headers).toEqual({
      "Authorization": "Bearer fake-key",
      "content-type": "application/json",
    });
    expect(JSON.parse(options.body)).toEqual({
      model: "meta/llama-3.1-70b-instruct",
      messages: [{ role: "user", content: "Prompt" }],
    });
  });

  it("throws clear error if NVIDIA NIM API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => "Rate limit exceeded",
    } as unknown as Response);
    const client = createLlmClient("fake-key", {
      provider: "nvidia",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "NVIDIA NIM API failed (429): Rate limit exceeded"
    );
  });
});

describe("LlmClient - Gemini provider", () => {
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
        candidates: [{ content: { parts: [{ text: content }] } }],
      }),
    } as unknown as Response);
  }

  it("returns content successfully if first attempt lints clean", async () => {
    setupMockFetch("Great AI text from Gemini");
    mockExecFile.mockImplementation((_cmd, _args, cb) => {
      cb(null, { stdout: "0 high-severity tell(s). Fix these first." });
    });
    const client = createLlmClient("fake-key", {
      provider: "gemini",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    const result = await client.draftWithLintGate("Prompt");
    expect(result.attempts).toBe(1);
    expect(result.lintPassed).toBe(true);
    expect(result.content).toBe("Great AI text from Gemini");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockExecFile).toHaveBeenCalledTimes(1);

    const fetchCall = mockFetch.mock.calls[0];
    const url = fetchCall[0];
    const options = fetchCall[1];
    // Header auth (x-goog-api-key), not a ?key= query param - a query-string
    // secret lands in server/proxy access logs far more readily than a
    // header does. Assert the key is NOT in the URL as well as IS in the
    // header, so a regression back to the query-string form fails loudly.
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    expect(url).not.toContain("fake-key");
    expect(options.headers).toEqual({
      "x-goog-api-key": "fake-key",
      "content-type": "application/json",
    });
    expect(options.headers.Authorization).toBeUndefined();
    expect(JSON.parse(options.body)).toEqual({
      contents: [{ parts: [{ text: "Prompt" }] }],
    });
  });

  it("throws clear error if Gemini API returns non-ok response", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized API key for Gemini",
    } as unknown as Response);
    const client = createLlmClient("fake-key", {
      provider: "gemini",
      fetchFn: mockFetch as typeof fetch,
      execFileFn: mockExecFile as any,
    });
    await expect(client.draftWithLintGate("Prompt")).rejects.toThrow(
      "Gemini API failed (401): Unauthorized API key for Gemini"
    );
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

  describe("describeImage", () => {
    const publicResolver = async () => ["93.184.216.34"]; // any public-looking IP

    it("groq: sends the image URL directly, no base64 fetch needed", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: "A red shoe." } }] }),
      } as unknown as Response);

      const client = createLlmClient("fake-key", { provider: "groq", fetchFn: mockFetch as typeof fetch });
      const result = await client.describeImage!("https://cdn.example.com/shoe.jpg", "describe it");

      expect(result.content).toBe("A red shoe.");
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
      const body = JSON.parse(init.body);
      expect(body.model).toBe("qwen/qwen3.6-27b");
      expect(body.messages[0].content).toEqual([
        { type: "text", text: "describe it" },
        { type: "image_url", image_url: { url: "https://cdn.example.com/shoe.jpg" } },
      ]);
    });

    it("gemini: fetches the image, base64-encodes it, sends inline_data with the real mime type", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/png" }),
        arrayBuffer: async () => new TextEncoder().encode("fake-png-bytes").buffer,
      } as unknown as Response);
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: "A blue hat." }] } }] }),
      } as unknown as Response);

      const client = createLlmClient("fake-key", {
        provider: "gemini",
        fetchFn: mockFetch as typeof fetch,
        dnsResolver: publicResolver,
      });
      const result = await client.describeImage!("https://cdn.example.com/hat.png", "describe it");

      expect(result.content).toBe("A blue hat.");
      expect(mockFetch).toHaveBeenCalledTimes(2);
      const [imgUrl, imgInit] = mockFetch.mock.calls[0];
      expect(imgUrl).toBe("https://cdn.example.com/hat.png");
      expect(imgInit).toEqual({ redirect: "manual" });
      const [, apiInit] = mockFetch.mock.calls[1];
      const body = JSON.parse(apiInit.body);
      expect(body.contents[0].parts[1].inline_data.mime_type).toBe("image/png");
      expect(body.contents[0].parts[1].inline_data.data).toBe(
        Buffer.from(new TextEncoder().encode("fake-png-bytes")).toString("base64")
      );
    });

    it("gemini: refuses to fetch an image URL that resolves to a private IP (SSRF)", async () => {
      const client = createLlmClient("fake-key", {
        provider: "gemini",
        fetchFn: mockFetch as typeof fetch,
      });

      await expect(client.describeImage!("http://127.0.0.1/evil.jpg")).rejects.toThrow(
        /private\/reserved address/
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("gemini: refuses to follow a redirect into a private IP (metadata endpoint)", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 302,
        headers: new Headers({ location: "http://169.254.169.254/latest/meta-data/" }),
      } as unknown as Response);

      const client = createLlmClient("fake-key", {
        provider: "gemini",
        fetchFn: mockFetch as typeof fetch,
        dnsResolver: publicResolver,
      });

      await expect(client.describeImage!("https://cdn.example.com/redirect.jpg")).rejects.toThrow(
        /private\/reserved address/
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("gemini: rejects a non-image content-type", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "text/html" }),
      } as unknown as Response);

      const client = createLlmClient("fake-key", {
        provider: "gemini",
        fetchFn: mockFetch as typeof fetch,
        dnsResolver: publicResolver,
      });

      await expect(client.describeImage!("https://cdn.example.com/notanimage")).rejects.toThrow(
        /did not return an image content-type/
      );
    });

    it("gemini: rejects an image over the size cap via Content-Length", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/jpeg", "content-length": String(21 * 1024 * 1024) }),
      } as unknown as Response);

      const client = createLlmClient("fake-key", {
        provider: "gemini",
        fetchFn: mockFetch as typeof fetch,
        dnsResolver: publicResolver,
      });

      await expect(client.describeImage!("https://cdn.example.com/huge.jpg")).rejects.toThrow(
        /exceeds/
      );
    });

    it("anthropic/openai: describeImage is not present on the client at all", () => {
      const anthropicClient = createLlmClient("fake-key", { provider: "anthropic", fetchFn: mockFetch as typeof fetch });
      const openaiClient = createLlmClient("fake-key", { provider: "openai", fetchFn: mockFetch as typeof fetch });
      expect(anthropicClient.describeImage).toBeUndefined();
      expect(openaiClient.describeImage).toBeUndefined();
    });
  });
});
