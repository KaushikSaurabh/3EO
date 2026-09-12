import { describe, it, expect, vi } from "vitest";
import { buildStyleContext } from "./content-style-context.js";
import type { StepContext } from "./types.js";

describe("buildStyleContext", () => {
  it("returns empty string when no history exists", async () => {
    const mockDb = {
      selectFrom: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      execute: vi.fn().mockResolvedValue([]),
    } as unknown as StepContext["db"];

    const result = await buildStyleContext(mockDb, "tenant-1", "some_kind");
    expect(result).toBe("");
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
