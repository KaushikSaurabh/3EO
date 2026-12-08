import { describe, it, expect, vi } from "vitest";
import { createDefaultRegistry } from "./registry.js";
import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";

describe("registry", () => {
  it("prepareInput for image-alt-audit builds input from seeded tenant_properties row", async () => {
    const registry = createDefaultRegistry();
    const entry = registry["image-alt-audit"];
    expect(entry).toBeDefined();

    const mockProperty = { property_id: "https://example.com" };

    const selectTakeFirst = vi.fn().mockResolvedValue(mockProperty);
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectAll = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue(whereChain),
    });

    const trx = {
      selectFrom: vi.fn().mockReturnValue({
        selectAll,
      }),
    } as unknown as Kysely<Database>;

    const input = await entry!.prepareInput(trx, "t1", "run-1");

    expect(trx.selectFrom).toHaveBeenCalledWith("tenant_properties");
    expect(input).toEqual({
      siteUrl: "https://example.com",
      runId: "run-1",
    });
  });

  it("throws error if no site_url property is configured for image-alt-audit", async () => {
    const registry = createDefaultRegistry();
    const entry = registry["image-alt-audit"];

    const selectTakeFirst = vi.fn().mockResolvedValue(undefined);
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;

    const selectAll = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue(whereChain),
    });

    const trx = {
      selectFrom: vi.fn().mockReturnValue({
        selectAll,
      }),
    } as unknown as Kysely<Database>;

    await expect(entry!.prepareInput(trx, "t1", "run-1")).rejects.toThrow(
      "image-alt-audit: tenant t1 has no site base_url property configured"
    );
  });
});

describe("recentDaysRange (the health score's rolling window)", () => {
  it("is the 28 days ending three days ago, in UTC", async () => {
    const { recentDaysRange } = await import("./registry.js");
    expect(recentDaysRange(new Date("2026-12-08T09:00:00Z"))).toEqual({ periodStart: "2026-11-08", periodEnd: "2026-12-05" });
    // late in the UTC day and across a month and year boundary
    expect(recentDaysRange(new Date("2027-01-02T23:59:00Z"))).toEqual({ periodStart: "2026-12-03", periodEnd: "2026-12-30" });
  });

  it("moves by one day each day, so each daily run stores its own point", async () => {
    const { recentDaysRange } = await import("./registry.js");
    const a = recentDaysRange(new Date("2026-12-08T00:00:00Z"));
    const b = recentDaysRange(new Date("2026-12-09T00:00:00Z"));
    expect(b.periodEnd).toBe("2026-12-06");
    expect(a.periodEnd).not.toBe(b.periodEnd);
  });
});
