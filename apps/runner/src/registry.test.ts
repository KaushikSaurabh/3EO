import { describe, it, expect, vi } from "vitest";
import { createDefaultRegistry } from "./registry.js";

describe("registry", () => {
  it("internal-linking-audit uses GSC site_url to prepare input", async () => {
    const registry = createDefaultRegistry();
    const entry = registry["internal-linking-audit"];
    
    expect(entry).toBeDefined();

    const selectTakeFirst = vi.fn().mockResolvedValue({
      property_id: "https://example.com/",
    });
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;
    const selectAll = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue(whereChain) });
    const trx = {
      selectFrom: vi.fn().mockReturnValue({ selectAll }),
    };

    const input = await entry!.prepareInput(trx as never, "tenant-1", "run-1");

    expect(trx.selectFrom).toHaveBeenCalledWith("tenant_properties");
    expect(input).toEqual({
      siteUrl: "https://example.com/",
      runId: "run-1",
    });
  });

  it("throws error when tenant is missing site_url", async () => {
    const registry = createDefaultRegistry();
    const entry = registry["internal-linking-audit"];
    
    const selectTakeFirst = vi.fn().mockResolvedValue(undefined);
    const whereChain: Record<string, unknown> = {};
    whereChain["where"] = vi.fn().mockReturnValue(whereChain);
    whereChain["executeTakeFirst"] = selectTakeFirst;
    const selectAll = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue(whereChain) });
    const trx = {
      selectFrom: vi.fn().mockReturnValue({ selectAll }),
    };

    await expect(entry!.prepareInput(trx as never, "tenant-1", "run-1")).rejects.toThrow(/tenant tenant-1 has no GSC site_url property configured/);
  });
});
