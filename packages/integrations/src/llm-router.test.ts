import { describe, it, expect, vi } from "vitest";
import { createLlmRouter, testLlmProviders } from "./llm-router.js";
import type { LlmClient, LlmDraftResult } from "@3eo/tasks";

function fakeClient(result: LlmDraftResult | Error): LlmClient {
  return {
    draftWithLintGate: vi.fn().mockImplementation(() => {
      if (result instanceof Error) return Promise.reject(result);
      return Promise.resolve(result);
    }),
  };
}

const okResult: LlmDraftResult = { content: "hi", attempts: 1, lintPassed: true, lintOutput: "" };

describe("createLlmRouter", () => {
  describe("describeImage", () => {
    it("falls through when an entry lacks the method and throws clear combined error", async () => {
      const anthropicClient = {
        draftWithLintGate: vi.fn(),
      }; // No describeImage
      
      const groqClient = {
        draftWithLintGate: vi.fn(),
        describeImage: vi.fn().mockRejectedValue(new Error("groq failed")),
      };
      
      const router = createLlmRouter([
        { name: "Anthropic", client: anthropicClient as any },
        { name: "Groq", client: groqClient as any },
      ]);
      
      await expect(router.describeImage!("http://img", "prompt")).rejects.toThrow(
        /Anthropic: vision not supported \(describeImage missing\).*Groq: groq failed/s
      );
    });

    it("succeeds if a fallback has the method and succeeds", async () => {
      const anthropicClient = {
        draftWithLintGate: vi.fn(),
      }; // No describeImage
      
      const groqClient = {
        draftWithLintGate: vi.fn(),
        describeImage: vi.fn().mockResolvedValue({ content: "groq success" }),
      };
      
      const router = createLlmRouter([
        { name: "Anthropic", client: anthropicClient as any },
        { name: "Groq", client: groqClient as any },
      ]);
      
      const result = await router.describeImage!("http://img", "prompt");
      expect(result.content).toBe("groq success");
      expect(groqClient.describeImage).toHaveBeenCalledWith("http://img", "prompt");
    });
  });

  it("throws when constructed with no entries", () => {
    expect(() => createLlmRouter([])).toThrow(/at least one provider/);
  });

  it("calls the single entry directly, no fallback needed", async () => {
    const client = fakeClient(okResult);
    const router = createLlmRouter([{ name: "anthropic", client }]);

    const result = await router.draftWithLintGate("prompt");

    expect(result).toBe(okResult);
    expect(client.draftWithLintGate).toHaveBeenCalledWith("prompt", undefined, undefined);
  });

  it("falls through to the next provider on a hard failure", async () => {
    const primary = fakeClient(new Error("network error"));
    const secondary = fakeClient(okResult);
    const router = createLlmRouter([
      { name: "anthropic", client: primary },
      { name: "groq", client: secondary },
    ]);

    const result = await router.draftWithLintGate("prompt");

    expect(result).toBe(okResult);
    expect(primary.draftWithLintGate).toHaveBeenCalled();
    expect(secondary.draftWithLintGate).toHaveBeenCalled();
  });

  it("does NOT fall through on a lintPassed:false result - that's a valid outcome, not a provider failure", async () => {
    const lintFailedResult: LlmDraftResult = { content: "bad", attempts: 3, lintPassed: false, lintOutput: "2 tells" };
    const primary = fakeClient(lintFailedResult);
    const secondary = fakeClient(okResult);
    const router = createLlmRouter([
      { name: "anthropic", client: primary },
      { name: "groq", client: secondary },
    ]);

    const result = await router.draftWithLintGate("prompt");

    expect(result).toBe(lintFailedResult);
    expect(secondary.draftWithLintGate).not.toHaveBeenCalled();
  });

  it("passes the lint profile through to the provider client, including on fallback", async () => {
    const a = fakeClient(new Error("a is down"));
    const b = fakeClient(okResult);
    const router = createLlmRouter([
      { name: "anthropic", client: a },
      { name: "groq", client: b },
    ]);
    await router.draftWithLintGate("prompt", 2, { profile: "structured" });
    expect(a.draftWithLintGate).toHaveBeenCalledWith("prompt", 2, { profile: "structured" });
    expect(b.draftWithLintGate).toHaveBeenCalledWith("prompt", 2, { profile: "structured" });
  });

  it("throws a combined error listing every provider's failure when all fail", async () => {
    const a = fakeClient(new Error("a is down"));
    const b = fakeClient(new Error("b is down"));
    const router = createLlmRouter([
      { name: "anthropic", client: a },
      { name: "groq", client: b },
    ]);

    await expect(router.draftWithLintGate("prompt")).rejects.toThrow(/anthropic: a is down[\s\S]*groq: b is down/);
  });

  it("rotate policy cycles the starting entry across successive calls", async () => {
    const a = fakeClient(okResult);
    const b = fakeClient(okResult);
    const router = createLlmRouter([{ name: "a", client: a }, { name: "b", client: b }], "rotate");

    await router.draftWithLintGate("first");
    await router.draftWithLintGate("second");

    // First call should try "a" first, second call should try "b" first.
    expect(a.draftWithLintGate).toHaveBeenNthCalledWith(1, "first", undefined, undefined);
    expect(b.draftWithLintGate).toHaveBeenNthCalledWith(1, "second", undefined, undefined);
  });
});

describe("testLlmProviders", () => {
  it("reports success and latency for a working provider", async () => {
    const client = fakeClient(okResult);
    const results = await testLlmProviders([{ name: "anthropic", client }]);

    expect(results).toHaveLength(1);
    expect(results[0].provider).toBe("anthropic");
    expect(results[0].success).toBe(true);
    expect(results[0].latencyMs).toBeGreaterThanOrEqual(0);
    expect(client.draftWithLintGate).toHaveBeenCalledWith("Reply with the single word: ok", 1);
  });

  it("reports failure with the error message for a broken provider", async () => {
    const client = fakeClient(new Error("401 unauthorized"));
    const results = await testLlmProviders([{ name: "groq", client }]);

    expect(results[0].success).toBe(false);
    expect(results[0].error).toBe("401 unauthorized");
  });

  it("tests every provider independently, one failure doesn't affect another's result", async () => {
    const good = fakeClient(okResult);
    const bad = fakeClient(new Error("boom"));
    const results = await testLlmProviders([
      { name: "good", client: good },
      { name: "bad", client: bad },
    ]);

    expect(results.find((r) => r.provider === "good")?.success).toBe(true);
    expect(results.find((r) => r.provider === "bad")?.success).toBe(false);
  });
});
