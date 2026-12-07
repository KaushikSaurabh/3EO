import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildStyleContext, HOUSE_STYLE_RULES } from "./content-style-context.js";
import type { StepContext } from "./types.js";

describe("buildStyleContext", () => {
  it("returns just the standing house style rules when no history exists", async () => {
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn().mockResolvedValue([]),
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result.trim()).toBe(HOUSE_STYLE_RULES);
    expect(result).not.toContain("Approved examples");
    expect(result).not.toContain("Past mistakes");
  });

  it("house rules name every banned word the lint enforces, so the two cannot drift", () => {
    // the lint's BANNED list lives in scripts/ai_tell_lint.py; read it and require each word to be in the rules
    const source = readFileSync(join(__dirname, "../../../scripts/ai_tell_lint.py"), "utf8");
    const block = source.match(/BANNED = \(([\s\S]*?)\)\.split\(\)/)?.[1] ?? "";
    const words = Array.from(block.matchAll(/"([^"]+)"/g)).flatMap((m) => m[1]!.split(/\s+/)).filter(Boolean);
    expect(words.length).toBeGreaterThan(20);
    for (const word of words) expect(HOUSE_STYLE_RULES.toLowerCase(), word).toContain(word.toLowerCase());
  });

  it("builds context with approved rows only", async () => {
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn()
        .mockResolvedValueOnce([{ content: "Approved content 1" }, { content: "Approved content 2" }])
        .mockResolvedValueOnce([]), // no lint_failed rows
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result).toContain("Approved examples - match this style:");
    expect(result).toContain("Approved content 1");
    expect(result).toContain("Approved content 2");
    expect(result).not.toContain("Past mistakes");
  });

  it("builds context with lint_failed rows only and extracts [!] lines", async () => {
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn()
        .mockResolvedValueOnce([]) // no approved rows
        .mockResolvedValueOnce([
          { lint_output: "Some text\n[!] Bad vocab used\n[ ] Low severity issue" },
          { lint_output: "[!] Em-dash found\n[!] Bad vocab used" }
        ]),
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result).not.toContain("Approved examples");
    expect(result).toContain("Past mistakes - do not repeat these:");
    expect(result).toContain("- Bad vocab used\n");
    expect(result).toContain("- Em-dash found\n");
    expect(result).not.toContain("Low severity issue");
  });

  it("caps approved content length at 800 chars", async () => {
    const longContent = "A".repeat(1000);
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn()
        .mockResolvedValueOnce([{ content: longContent }])
        .mockResolvedValueOnce([]),
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result).toContain("Approved examples");
    expect(result).toContain("A".repeat(800) + "...");
    expect(result).not.toContain("A".repeat(801));
  });

  it("deduplicates lint error lines", async () => {
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { lint_output: "[!] Error A\n[!] Error B" },
          { lint_output: "[!] Error A\n[!] Error C" }
        ]),
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result).toContain("Past mistakes - do not repeat these:");
    const matchA = result.match(/- Error A/g);
    expect(matchA?.length).toBe(1);
    expect(result).toContain("- Error B");
    expect(result).toContain("- Error C");
  });
});

describe("house style rules on facts", () => {
  it("never tell a model without web access to cite a named source for every number (it invents the source)", () => {
    expect(HOUSE_STYLE_RULES).not.toMatch(/named source and year/i);
    expect(HOUSE_STYLE_RULES).not.toMatch(/Every number needs/i);
  });
  it("say figures, dates and sources come only from supplied material, never invented, with a way to leave a gap", () => {
    expect(HOUSE_STYLE_RULES).toContain("only if it is given in the material you were supplied");
    expect(HOUSE_STYLE_RULES).toContain("Never invent one");
    expect(HOUSE_STYLE_RULES).toContain("[SOURCE NEEDED: what to look up]");
  });
});
