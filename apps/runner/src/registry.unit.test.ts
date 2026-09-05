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
