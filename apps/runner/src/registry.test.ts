import { describe, it, expect, vi } from "vitest";
import { createDefaultRegistry } from "./registry.js";
import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";

describe("createDefaultRegistry", () => {
  const registry = createDefaultRegistry();
  const runId = "test-run-id";
  const tenantId = "test-tenant-id";

  const createMockTrx = (mockProperty: { property_id: string } | null) => {
    const executeTakeFirst = vi.fn().mockResolvedValue(mockProperty);
    const whereType = vi.fn().mockReturnValue({ executeTakeFirst });
    const whereProvider = vi.fn().mockReturnValue({ where: whereType });
    const whereTenant = vi.fn().mockReturnValue({ where: whereProvider });
    const selectAll = vi.fn().mockReturnValue({ where: whereTenant });
    const selectFrom = vi.fn().mockReturnValue({ selectAll });

    return {
      selectFrom,
      // For exposing what was passed to where
      _whereType: whereType,
      _whereProvider: whereProvider,
      _whereTenant: whereTenant,
    } as unknown as Kysely<Database>;
  };

  it("registers all 9 Tier A tasks", () => {
    const keys = Object.keys(registry);
    expect(keys).toEqual([
      "gsc-health",
      "gsc-technical-health",
      "ai-crawler-audit",
      "ga4-analysis",
      "psi-cwv",
      "schema-validation",
      "sitemap-review",
      "image-alt-audit",
      "internal-linking-audit",
    ]);
  });

  describe("gsc-health", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["gsc-health"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
      expect(input.periodDates).toHaveLength(5);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["gsc-health"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("gsc-technical-health", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["gsc-technical-health"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
      expect(input.urlsToInspect).toEqual(["https://example.com"]);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["gsc-technical-health"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("ai-crawler-audit", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["ai-crawler-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["ai-crawler-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("ga4-analysis", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "123456" });
      const input = await registry["ga4-analysis"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.propertyId).toBe("123456");
      expect(input.runId).toBe(runId);
      expect(input.periodDates).toHaveLength(5);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["ga4-analysis"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GA4 property_id property configured/
      );
    });
  });

  describe("psi-cwv", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["psi-cwv"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.url).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["psi-cwv"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("schema-validation", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["schema-validation"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.urls).toEqual(["https://example.com"]);
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["schema-validation"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("sitemap-review", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com" });
      const input = await registry["sitemap-review"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["sitemap-review"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("internal-linking-audit", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ property_id: "https://example.com/" });
      const input = await registry["internal-linking-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx(null);
      await expect(registry["internal-linking-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });
});
