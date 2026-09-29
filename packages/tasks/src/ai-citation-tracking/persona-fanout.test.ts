import { describe, it, expect, vi } from "vitest";
import { generatePersonaVariants } from "./persona-fanout.js";
import type { LlmClient } from "../types.js";

describe("generatePersonaVariants", () => {
  it("should generate variants for the default personas", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockImplementation(async (prompt: string) => {
        if (prompt.includes("CMO")) {
          return { content: "Enterprise marketing strategy for B2B SEO", attempts: 1, lintPassed: true, lintOutput: "" };
        }
        if (prompt.includes("Founder/small-business-owner")) {
          return { content: "How to get my small business to show up on Google", attempts: 1, lintPassed: true, lintOutput: "" };
        }
        if (prompt.includes("SEO/marketing manager")) {
          return { content: "Best tactics to improve organic visibility in 2024", attempts: 1, lintPassed: true, lintOutput: "" };
        }
        return { content: "Fallback content", attempts: 1, lintPassed: true, lintOutput: "" };
      }),
    };

    const prompt = "How to improve SEO";
    const results = await generatePersonaVariants(mockLlmClient, prompt);

    expect(results).toHaveLength(3);
    expect(results[0].persona).toBe("CMO");
    expect(results[0].variant).toBe("Enterprise marketing strategy for B2B SEO");

    expect(results[1].persona).toBe("Founder/small-business-owner");
    expect(results[1].variant).toBe("How to get my small business to show up on Google");

    expect(results[2].persona).toBe("SEO/marketing manager");
    expect(results[2].variant).toBe("Best tactics to improve organic visibility in 2024");

    expect(mockLlmClient.draftWithLintGate).toHaveBeenCalledTimes(3);
  });

  it("should generate variants for custom provided personas", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockImplementation(async (prompt: string) => {
        if (prompt.includes("CTO")) {
          return { content: "Technical architecture considerations for SEO optimization", attempts: 1, lintPassed: true, lintOutput: "" };
        }
        if (prompt.includes("Sales Rep")) {
          return { content: "How does SEO help me close more deals", attempts: 1, lintPassed: true, lintOutput: "" };
        }
        return { content: "Fallback content", attempts: 1, lintPassed: true, lintOutput: "" };
      }),
    };

    const prompt = "How to improve SEO";
    const customPersonas = ["CTO", "Sales Rep"];
    const results = await generatePersonaVariants(mockLlmClient, prompt, customPersonas);

    expect(results).toHaveLength(2);
    expect(results[0].persona).toBe("CTO");
    expect(results[0].variant).toBe("Technical architecture considerations for SEO optimization");

    expect(results[1].persona).toBe("Sales Rep");
    expect(results[1].variant).toBe("How does SEO help me close more deals");

    expect(mockLlmClient.draftWithLintGate).toHaveBeenCalledTimes(2);
  });

  it("should strip surrounding quotes if the LLM includes them", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockResolvedValue({
        content: '"Quoted prompt variant"',
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      }),
    };

    const prompt = "How to improve SEO";
    const customPersonas = ["Quoted Persona"];
    const results = await generatePersonaVariants(mockLlmClient, prompt, customPersonas);

    expect(results).toHaveLength(1);
    expect(results[0].persona).toBe("Quoted Persona");
    expect(results[0].variant).toBe("Quoted prompt variant"); // quotes removed
  });

  it("should pass the non-negotiables in the prompt", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockResolvedValue({
        content: "Test variant",
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      }),
    };

    const prompt = "How to improve SEO";
    await generatePersonaVariants(mockLlmClient, prompt, ["Test Persona"]);

    expect(mockLlmClient.draftWithLintGate).toHaveBeenCalledWith(
      expect.stringContaining("Do NOT include any em-dashes")
    );
    expect(mockLlmClient.draftWithLintGate).toHaveBeenCalledWith(
      expect.stringContaining("Do NOT include AI-writing tells")
    );
  });

  it("should skip empty or purely whitespace outputs", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockResolvedValue({
        content: "   ",
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      }),
    };
    const results = await generatePersonaVariants(mockLlmClient, "prompt", ["A"]);
    expect(results).toHaveLength(0);
  });

  it("should skip outputs that are overly long (>250 chars)", async () => {
    const longString = "A".repeat(251);
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockResolvedValue({
        content: longString,
        attempts: 1,
        lintPassed: true,
        lintOutput: "",
      }),
    };
    const results = await generatePersonaVariants(mockLlmClient, "prompt", ["A"]);
    expect(results).toHaveLength(0);
  });

  it("should gracefully handle LLM client errors and continue to the next persona", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockImplementation(async (prompt: string) => {
        if (prompt.includes("Fail Persona")) {
          throw new Error("LLM failure");
        }
        return { content: "Success variant", attempts: 1, lintPassed: true, lintOutput: "" };
      }),
    };

    const results = await generatePersonaVariants(mockLlmClient, "prompt", ["Fail Persona", "Success Persona"]);
    expect(results).toHaveLength(1);
    expect(results[0].persona).toBe("Success Persona");
    expect(results[0].variant).toBe("Success variant");
  });

  it("should return an empty array if the prompt is empty after sanitization", async () => {
    const mockLlmClient: LlmClient = {
      draftWithLintGate: vi.fn().mockResolvedValue({ content: "Valid variant", attempts: 1, lintPassed: true, lintOutput: "" }),
    };
    // Testing control characters and spaces
    const results = await generatePersonaVariants(mockLlmClient, "   \n \t \x1B  ", ["A"]);
    expect(results).toHaveLength(0);
    expect(mockLlmClient.draftWithLintGate).not.toHaveBeenCalled();
  });
});
