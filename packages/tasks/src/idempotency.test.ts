import { describe, it, expect } from "vitest";
import { deriveIdempotencyKey } from "./idempotency.js";

describe("deriveIdempotencyKey", () => {
  const base = {
    tenantId: "tenant-1",
    taskId: "gsc-health",
    logicalPeriod: "2026-09-02",
    stepName: "fetch",
  };

  it("is deterministic for identical inputs", () => {
    expect(deriveIdempotencyKey(base)).toBe(deriveIdempotencyKey({ ...base }));
  });

  it("does NOT depend on call time — two calls a second apart still match", async () => {
    const first = deriveIdempotencyKey(base);
    await new Promise((r) => setTimeout(r, 5));
    const second = deriveIdempotencyKey(base);
    expect(first).toBe(second);
  });

  it("changes when tenantId changes", () => {
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, tenantId: "tenant-2" })
    );
  });

  it("changes when taskId changes", () => {
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, taskId: "ga4-analysis" })
    );
  });

  it("changes when logicalPeriod changes", () => {
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, logicalPeriod: "2026-09-03" })
    );
  });

  it("changes when stepName changes", () => {
    expect(deriveIdempotencyKey(base)).not.toBe(
      deriveIdempotencyKey({ ...base, stepName: "write" })
    );
  });

  it("throws if any required field is missing", () => {
    expect(() => deriveIdempotencyKey({ ...base, tenantId: "" })).toThrow();
  });
});
