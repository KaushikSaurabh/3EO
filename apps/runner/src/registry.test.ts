import { describe, it, expect } from "vitest";
import { createDefaultRegistry } from "./registry.js";
import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";

describe("createDefaultRegistry", () => {
  const registry = createDefaultRegistry();
  const runId = "test-run-id";
  const tenantId = "test-tenant-id";

  /**
   * Keyed by "provider:property_type" (e.g. "gsc:site_url", "site:base_url")
   * so a single mock trx can serve prepareInput implementations that query
   * MORE THAN ONE property - several tasks now need both the GSC identifier
   * and the real base URL, which are deliberately different values.
   */
  const createMockTrx = (
    properties: Record<string, { property_id: string } | null>
  ) => {
    const selectFrom = () => ({
      selectAll: () => ({
        where: (_c1: string, _o1: string, _tenantVal: string) => ({
          where: (_c2: string, _o2: string, providerVal: string) => ({
            where: (_c3: string, _o3: string, typeVal: string) => ({
              executeTakeFirst: () =>
                Promise.resolve(properties[`${providerVal}:${typeVal}`] ?? null),
            }),
          }),
        }),
      }),
    });

    return { selectFrom } as unknown as Kysely<Database>;
  };

  it("registers all 31 tasks", () => {
    const keys = Object.keys(registry);
    expect(keys).toEqual([
      "health-score",
      "gsc-health",
      "gsc-query-opportunities",
      "gsc-technical-health",
      "ai-crawler-audit",
      "ga4-analysis",
      "psi-cwv",
      "schema-validation",
      "ai-discovery-files-audit",
      "sitemap-review",
      "image-alt-audit",
      "internal-linking-audit",
      "monthly-report",
      "audit-report",
      "blog-post-draft",
      "article-writer",
      "keyword-research",
      "backlink-audit",
      "on-page-content-health",
      "direct-answer-optimization",
      "schema-generation",
      "rank-tracking",
      "trusted-source-discovery",
      "ai-citation-setup-suggestion",
      "ai-citation-tracking",
      "competitor-serp-benchmark",
      "page-speed-recommendations",
      "internal-linking-remediation",
      "backlink-list",
      "alt-text-generation",
      "competitor-battlecards",
    ]);
  });

  describe("gsc-health", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ "gsc:site_url": { property_id: "sc-domain:example.com" } });
      const input = await registry["gsc-health"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("sc-domain:example.com");
      expect(input.runId).toBe(runId);
      expect(input.periodDates).toHaveLength(5);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["gsc-health"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });
  });

  describe("gsc-technical-health", () => {
    it("builds correct input when both properties exist - siteUrl stays the GSC identifier, urlsToInspect uses the real base URL", async () => {
      const trx = createMockTrx({
        "gsc:site_url": { property_id: "sc-domain:example.com" },
        "site:base_url": { property_id: "https://example.com" },
      });
      const input = await registry["gsc-technical-health"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("sc-domain:example.com");
      expect(input.runId).toBe(runId);
      expect(input.urlsToInspect).toEqual(["https://example.com"]);
    });

    it("throws clear error when GSC property is missing", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      await expect(registry["gsc-technical-health"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({ "gsc:site_url": { property_id: "sc-domain:example.com" } });
      await expect(registry["gsc-technical-health"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("ai-crawler-audit", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      const input = await registry["ai-crawler-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["ai-crawler-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("ga4-analysis", () => {
    it("builds correct input when property exists", async () => {
      const trx = createMockTrx({ "ga4:property_id": { property_id: "123456" } });
      const input = await registry["ga4-analysis"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.propertyId).toBe("123456");
      expect(input.runId).toBe(runId);
      expect(input.periodDates).toHaveLength(5);
    });

    it("throws clear error when property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["ga4-analysis"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GA4 property_id property configured/
      );
    });
  });

  describe("psi-cwv", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      const input = await registry["psi-cwv"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.url).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["psi-cwv"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("schema-validation", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      const input = await registry["schema-validation"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.urls).toEqual(["https://example.com"]);
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["schema-validation"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("ai-discovery-files-audit", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      const input = await registry["ai-discovery-files-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.baseUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["ai-discovery-files-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("sitemap-review", () => {
    it("builds correct input with BOTH the GSC identifier and the real base URL, kept distinct", async () => {
      const trx = createMockTrx({
        "gsc:site_url": { property_id: "sc-domain:example.com" },
        "site:base_url": { property_id: "https://example.com" },
      });
      const input = await registry["sitemap-review"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("sc-domain:example.com");
      expect(input.baseUrl).toBe("https://example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when GSC property is missing", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com" } });
      await expect(registry["sitemap-review"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no GSC site_url property configured/
      );
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({ "gsc:site_url": { property_id: "sc-domain:example.com" } });
      await expect(registry["sitemap-review"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("image-alt-audit", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com/" } });
      const input = await registry["image-alt-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["image-alt-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("internal-linking-audit", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com/" } });
      const input = await registry["internal-linking-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.siteUrl).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["internal-linking-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("monthly-report", () => {
    it("builds correct input without needing property configuration", async () => {
      const trx = createMockTrx({});
      const input = await registry["monthly-report"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.runId).toBe(runId);
      expect(input.periodStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(input.periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(input.periodStart).getTime()).toBeLessThanOrEqual(new Date(input.periodEnd).getTime());
    });
  });

  describe("audit-report", () => {
    it("builds correct input without needing property configuration", async () => {
      const trx = createMockTrx({});
      const input = await registry["audit-report"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.runId).toBe(runId);
      expect(input.periodStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(input.periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(input.periodStart).getTime()).toBeLessThanOrEqual(new Date(input.periodEnd).getTime());
    });
  });

  describe("keyword-research", () => {
    // Needs both a tenant_properties lookup (target_keywords) and a
    // tenants-row lookup (locale) - a different query shape than
    // createMockTrx above supports (that one only ever queries
    // tenant_properties), so this gets its own small mock rather than
    // stretching the shared one to cover both tables.
    const createLocaleAwareMockTrx = (opts: {
      targetKeywords?: { property_id: string } | null;
      tenant?: { default_location_code: number; default_language_code: string } | null;
    }) => {
      const selectFrom = (table: string) => {
        if (table === "tenant_properties") {
          return {
            selectAll: () => ({
              where: () => ({
                where: () => ({
                  where: () => ({
                    executeTakeFirst: () => Promise.resolve(opts.targetKeywords ?? null),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "tenants") {
          return {
            select: () => ({
              where: () => ({
                executeTakeFirst: () => Promise.resolve(opts.tenant ?? null),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table in test mock: ${table}`);
      };
      return { selectFrom } as unknown as Kysely<Database>;
    };

    it("builds correct input from the configured keyword list and tenant locale", async () => {
      const trx = createLocaleAwareMockTrx({
        targetKeywords: { property_id: "seo tools, marketing strategy , content gap" },
        tenant: { default_location_code: 2356, default_language_code: "hi" },
      });
      const input = await registry["keyword-research"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.keywords).toEqual(["seo tools", "marketing strategy", "content gap"]);
      expect(input.locationCode).toBe(2356);
      expect(input.languageCode).toBe("hi");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when target_keywords property is missing", async () => {
      const trx = createLocaleAwareMockTrx({ targetKeywords: null, tenant: { default_location_code: 2840, default_language_code: "en" } });
      await expect(registry["keyword-research"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no seo target_keywords property configured/
      );
    });

    it("throws clear error when tenant row itself is missing", async () => {
      const trx = createLocaleAwareMockTrx({ targetKeywords: { property_id: "seo tools" }, tenant: null });
      await expect(registry["keyword-research"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id not found/
      );
    });
  });

  describe("backlink-audit", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com/" } });
      const input = await registry["backlink-audit"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.target).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["backlink-audit"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("on-page-content-health", () => {
    it("builds correct input without needing property configuration", async () => {
      const trx = createMockTrx({});
      const input = await registry["on-page-content-health"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.runId).toBe(runId);
      expect(input.periodStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(input.periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe("direct-answer-optimization", () => {
    it("builds correct input without needing property configuration", async () => {
      const trx = createMockTrx({});
      const input = await registry["direct-answer-optimization"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.runId).toBe(runId);
      expect(input.periodStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(input.periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe("schema-generation", () => {
    it("builds correct input from the real base URL", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com/" } });
      const input = await registry["schema-generation"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.baseUrl).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["schema-generation"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("rank-tracking", () => {
    // Needs three different lookups (target_keywords + base_url from
    // tenant_properties, locale from tenants) - a shape none of the
    // existing mocks above cover on their own, so this discriminates
    // tenant_properties queries by provider/property_type the same way
    // the real getProperty() helper does.
    const createRankTrackingMockTrx = (opts: {
      targetKeywords?: { property_id: string } | null;
      baseUrl?: { property_id: string } | null;
      tenant?: { default_location_code: number; default_language_code: string } | null;
    }) => {
      const selectFrom = (table: string) => {
        if (table === "tenant_properties") {
          return {
            selectAll: () => ({
              where: (_c1: string, _o1: string, _tenantVal: string) => ({
                where: (_c2: string, _o2: string, providerVal: string) => ({
                  where: (_c3: string, _o3: string, typeVal: string) => ({
                    executeTakeFirst: () => {
                      if (providerVal === "seo" && typeVal === "target_keywords") {
                        return Promise.resolve(opts.targetKeywords ?? null);
                      }
                      if (providerVal === "site" && typeVal === "base_url") {
                        return Promise.resolve(opts.baseUrl ?? null);
                      }
                      return Promise.resolve(null);
                    },
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "tenants") {
          return {
            select: () => ({
              where: () => ({
                executeTakeFirst: () => Promise.resolve(opts.tenant ?? null),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table in test mock: ${table}`);
      };
      return { selectFrom } as unknown as Kysely<Database>;
    };

    it("builds correct input from keywords, locale, and the base-url-derived domain", async () => {
      const trx = createRankTrackingMockTrx({
        targetKeywords: { property_id: "seo tools, marketing strategy" },
        baseUrl: { property_id: "https://example.com/pricing" },
        tenant: { default_location_code: 2840, default_language_code: "en" },
      });
      const input = await registry["rank-tracking"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.keywords).toEqual(["seo tools", "marketing strategy"]);
      expect(input.locationCode).toBe(2840);
      expect(input.languageCode).toBe("en");
      expect(input.siteDomain).toBe("example.com");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createRankTrackingMockTrx({
        targetKeywords: { property_id: "seo tools" },
        baseUrl: null,
        tenant: { default_location_code: 2840, default_language_code: "en" },
      });
      await expect(registry["rank-tracking"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("ai-citation-tracking", () => {
    it("builds correct input from tracked platforms and prompts", async () => {
      const trx = createMockTrx({
        "ai:tracked_platforms": { property_id: "chatgpt, claude" },
        "ai:tracked_prompts": { property_id: "prompt1, prompt2" },
        "site:base_url": { property_id: "https://www.3eo.ai" },
        "seo:competitor_domains": { property_id: "comp1.com, comp2.com" },
        "brand:name": { property_id: "3eo, 3eo.ai" }
      });
      const input = await registry["ai-citation-tracking"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.platforms).toEqual(["chatgpt", "claude"]);
      expect(input.prompts).toEqual(["prompt1", "prompt2"]);
      expect(input.siteDomain).toEqual("www.3eo.ai");
      expect(input.competitorDomains).toEqual(["comp1.com", "comp2.com"]);
      expect(input.brandNames).toEqual(["3eo", "3eo.ai"]);
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when tracked_platforms property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["ai-citation-tracking"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no ai tracked_platforms property configured/
      );
    });
  });

  describe("competitor-serp-benchmark", () => {
    // Same three-lookup shape as rank-tracking, plus a fourth
    // (competitor_domains) - extends that pattern rather than duplicating
    // createRankTrackingMockTrx wholesale.
    const createCompetitorBenchmarkMockTrx = (opts: {
      targetKeywords?: { property_id: string } | null;
      baseUrl?: { property_id: string } | null;
      competitorDomains?: { property_id: string } | null;
      tenant?: { default_location_code: number; default_language_code: string } | null;
    }) => {
      const selectFrom = (table: string) => {
        if (table === "tenant_properties") {
          return {
            selectAll: () => ({
              where: (_c1: string, _o1: string, _tenantVal: string) => ({
                where: (_c2: string, _o2: string, providerVal: string) => ({
                  where: (_c3: string, _o3: string, typeVal: string) => ({
                    executeTakeFirst: () => {
                      if (providerVal === "seo" && typeVal === "target_keywords") {
                        return Promise.resolve(opts.targetKeywords ?? null);
                      }
                      if (providerVal === "site" && typeVal === "base_url") {
                        return Promise.resolve(opts.baseUrl ?? null);
                      }
                      if (providerVal === "seo" && typeVal === "competitor_domains") {
                        return Promise.resolve(opts.competitorDomains ?? null);
                      }
                      return Promise.resolve(null);
                    },
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "tenants") {
          return {
            select: () => ({
              where: () => ({
                executeTakeFirst: () => Promise.resolve(opts.tenant ?? null),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table in test mock: ${table}`);
      };
      return { selectFrom } as unknown as Kysely<Database>;
    };

    it("builds correct input including competitor domains", async () => {
      const trx = createCompetitorBenchmarkMockTrx({
        targetKeywords: { property_id: "seo tools" },
        baseUrl: { property_id: "https://example.com/" },
        competitorDomains: { property_id: "rival1.com, rival2.com" },
        tenant: { default_location_code: 2840, default_language_code: "en" },
      });
      const input = await registry["competitor-serp-benchmark"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.keywords).toEqual(["seo tools"]);
      expect(input.siteDomain).toBe("example.com");
      expect(input.competitorDomains).toEqual(["rival1.com", "rival2.com"]);
      expect(input.locationCode).toBe(2840);
      expect(input.languageCode).toBe("en");
      expect(input.runId).toBe(runId);
    });

    it("defaults to an empty competitor list when none is configured", async () => {
      const trx = createCompetitorBenchmarkMockTrx({
        targetKeywords: { property_id: "seo tools" },
        baseUrl: { property_id: "https://example.com/" },
        competitorDomains: null,
        tenant: { default_location_code: 2840, default_language_code: "en" },
      });
      const input = await registry["competitor-serp-benchmark"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.competitorDomains).toEqual([]);
    });
  });

  describe("page-speed-recommendations", () => {
    it("needs no tenant properties - reads its own psi-cwv metrics directly", async () => {
      const trx = createMockTrx({});
      const input = await registry["page-speed-recommendations"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input).toEqual({ runId });
    });
  });

  describe("internal-linking-remediation", () => {
    it("needs no tenant properties - reads its own unresolved internal-linking-audit findings directly", async () => {
      const trx = createMockTrx({});
      const input = await registry["internal-linking-remediation"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input).toEqual({ runId });
    });
  });

  describe("backlink-list", () => {
    it("builds correct input from the real base URL, not the GSC identifier", async () => {
      const trx = createMockTrx({ "site:base_url": { property_id: "https://example.com/" } });
      const input = await registry["backlink-list"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input.target).toBe("https://example.com/");
      expect(input.runId).toBe(runId);
    });

    it("throws clear error when base_url property is missing", async () => {
      const trx = createMockTrx({});
      await expect(registry["backlink-list"]!.prepareInput(trx, tenantId, runId)).rejects.toThrow(
        /tenant test-tenant-id has no site base_url property configured/
      );
    });
  });

  describe("alt-text-generation", () => {
    it("needs no tenant properties - reads its own unresolved image-alt-audit findings directly", async () => {
      const trx = createMockTrx({});
      const input = await registry["alt-text-generation"]!.prepareInput(trx, tenantId, runId) as any;
      expect(input).toEqual({ runId });
    });
  });
});
