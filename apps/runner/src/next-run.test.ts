import { describe, it, expect } from "vitest";
import { calculateNextRunAt } from "./next-run.js";

describe("calculateNextRunAt", () => {
  it("advances daily cadence by 1 day relative to scheduled date", () => {
    const scheduled = new Date("2026-09-02T08:00:00Z");
    const next = calculateNextRunAt("daily", scheduled);
    expect(next.toISOString()).toBe("2026-09-03T08:00:00.000Z");
  });

  it("advances weekly cadence by 7 days relative to scheduled date", () => {
    const scheduled = new Date("2026-09-02T08:00:00Z");
    const next = calculateNextRunAt("weekly", scheduled);
    expect(next.toISOString()).toBe("2026-09-09T08:00:00.000Z");
  });

  it("advances monthly cadence by 1 month relative to scheduled date", () => {
    const scheduled = new Date("2026-09-02T08:00:00Z");
    const next = calculateNextRunAt("monthly", scheduled);
    expect(next.toISOString()).toBe("2026-10-02T08:00:00.000Z");
  });
});
