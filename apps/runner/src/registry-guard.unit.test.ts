import { describe, it, expect } from "vitest";
import { findUnreachableTaskIds } from "./registry-guard.js";

describe("findUnreachableTaskIds", () => {
  it("returns empty when every registry key has a seeded row", () => {
    expect(findUnreachableTaskIds(["a", "b"], ["a", "b", "c"])).toEqual([]);
  });

  it("flags a registry key with no seeded row - the actual bug class this guards against", () => {
    expect(findUnreachableTaskIds(["a", "b", "orphan"], ["a", "b"])).toEqual(["orphan"]);
  });

  it("flags multiple missing keys", () => {
    expect(findUnreachableTaskIds(["a", "b", "c"], [])).toEqual(["a", "b", "c"]);
  });

  it("does not flag extra seeded rows that have no registry entry (a different, non-fatal state)", () => {
    expect(findUnreachableTaskIds(["a"], ["a", "retired-task"])).toEqual([]);
  });
});
