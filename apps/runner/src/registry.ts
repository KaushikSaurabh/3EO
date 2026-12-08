import type { Kysely } from "kysely";
import { parseList, type Database } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import {
  gscHealthTask,
  gscQueryOpportunitiesTask,
  trustedSourceDiscoveryTask,
  gscTechnicalHealthTask,
  aiCrawlerAuditTask,
  ga4AnalysisTask,
  psiCwvTask,
  schemaValidationTask,
  aiDiscoveryFilesAuditTask,
  sitemapReviewTask,
  imageAltAuditTask,
  internalLinkingAuditTask,
  monthlyReportTask,
  auditReportTask,
  blogPostDraftTask,
  articleWriterTask,
  keywordResearchTask,
  backlinkAuditTask,
  onPageContentHealthTask,
  directAnswerOptimizationTask,
  schemaGenerationTask,
  rankTrackingTask,
  aiCitationTrackingTask,
  competitorSerpBenchmarkTask,
  pageSpeedRecommendationsTask,
  internalLinkingRemediationTask,
  backlinkListTask,
  altTextGenerationTask,
  aiCitationSetupSuggestionTask,
  competitorBattlecardsTask,
  healthScoreTask,
} from "@3eo/tasks";

export interface TaskRegistryEntry {
  module: TaskModule;
  prepareInput: (
    trx: Kysely<Database>,
    tenantId: string,
    runId: string
  ) => Promise<unknown>;
}

export type TaskRegistry = Record<string, TaskRegistryEntry>;

/**
 * A tenant's GSC site_url property (e.g. "sc-domain:example.com" for a
 * domain property) is the correct identifier for GSC API calls, but it is
 * NOT a fetchable URL - domain properties in particular have no http(s)://
 * form at all. Anything that actually crawls/fetches the site (the
 * crawler, PSI, schema validation, the real sitemap.xml file) needs a
 * SEPARATE real base URL instead. Conflating the two was a real bug: every
 * one of those tasks failed against a real domain property on their first
 * live run (invalid protocol / invalid PSI URL / GSC rejecting a URL that
 * isn't its own site identifier).
 */
async function getProperty(
  trx: Kysely<Database>,
  tenantId: string,
  provider: string,
  propertyType: string
): Promise<{ property_id: string } | undefined> {
  return trx
    .selectFrom("tenant_properties")
    .selectAll()
    .where("tenant_id", "=", tenantId)
    .where("provider", "=", provider)
    .where("property_type", "=", propertyType)
    .executeTakeFirst();
}

async function requireBaseUrl(
  trx: Kysely<Database>,
  tenantId: string,
  taskId: string
): Promise<string> {
  const prop = await getProperty(trx, tenantId, "site", "base_url");
  if (!prop) {
    throw new Error(
      `${taskId}: tenant ${tenantId} has no site base_url property configured`
    );
  }
  return prop.property_id;
}

/**
 * Google/AI-engine results are locale-dependent - a tenant's default
 * location_code/language_code (DataForSEO's own scheme, migrations/
 * 0006_tenant_locale.sql) is intrinsic tenant config, columns on `tenants`
 * itself, not a tenant_properties row - unlike requireBaseUrl above, this
 * can't be "missing" (the migration backfills a default for every existing
 * tenant and NOT NULL enforces it going forward), so this throws only if
 * the tenant row itself doesn't exist, not if locale was never explicitly
 * set.
 */
async function requireLocale(
  trx: Kysely<Database>,
  tenantId: string,
  taskId: string
): Promise<{ locationCode: number; languageCode: string }> {
  const tenant = await trx
    .selectFrom("tenants")
    .select(["default_location_code", "default_language_code"])
    .where("id", "=", tenantId)
    .executeTakeFirst();
  if (!tenant) {
    throw new Error(`${taskId}: tenant ${tenantId} not found`);
  }
  return {
    locationCode: tenant.default_location_code,
    languageCode: tenant.default_language_code,
  };
}

/**
 * PRD.md's own rule: a client-approved keyword list always wins over tool
 * data - keyword-research never invents keywords itself, only scores ones
 * it's given (packages/tasks/src/keyword-research/index.ts). Reuses
 * tenant_properties' existing (provider, property_type, property_id) shape,
 * same as requireBaseUrl above - unlike locale, a keyword list genuinely IS
 * a per-client configured property, not intrinsic tenant state, so it
 * belongs here rather than as its own tenants column. Stored as one
 * comma-separated string (property_id is TEXT, not an array column) -
 * upgrade to a real multi-row/JSON shape if a tenant ever needs more than
 * one named list.
 */
async function requireTargetKeywords(
  trx: Kysely<Database>,
  tenantId: string,
  taskId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "seo", "target_keywords");
  if (!prop) {
    throw new Error(
      `${taskId}: tenant ${tenantId} has no seo target_keywords property configured`
    );
  }
  return parseList(prop.property_id);
}

/**
 * Same reuse-a-tenant_properties-row shape as requireTargetKeywords above,
 * for competitor-serp-benchmark. A tenant with no competitors configured
 * just gets an empty list (own-domain-only benchmarking) rather than a
 * hard error - unlike keywords, "no competitors yet" is a normal, valid
 * starting state, not a missing-config bug.
 */
async function requireCompetitorDomains(
  trx: Kysely<Database>,
  tenantId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "seo", "competitor_domains");
  if (!prop) return [];
  return parseList(prop.property_id);
}

/**
 * Competitor names for text-mention matching.
 */
async function requireCompetitorNames(
  trx: Kysely<Database>,
  tenantId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "seo", "competitor_names");
  if (!prop) return [];
  return parseList(prop.property_id);
}

/**
 * Brand names for text-mention matching.
 */
async function requireBrandNames(
  trx: Kysely<Database>,
  tenantId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "brand", "name");
  if (!prop) throw new Error(`tenant ${tenantId} has no brand name property configured`);
  return parseList(prop.property_id);
}

async function requireTrackedPlatforms(
  trx: Kysely<Database>,
  tenantId: string,
  taskId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "ai", "tracked_platforms");
  if (!prop) {
    throw new Error(
      `${taskId}: tenant ${tenantId} has no ai tracked_platforms property configured`
    );
  }
  return parseList(prop.property_id);
}

async function requireTrackedPrompts(
  trx: Kysely<Database>,
  tenantId: string,
  taskId: string
): Promise<string[]> {
  const prop = await getProperty(trx, tenantId, "ai", "tracked_prompts");
  if (!prop) {
    throw new Error(
      `${taskId}: tenant ${tenantId} has no ai tracked_prompts property configured`
    );
  }
  return parseList(prop.property_id);
}



// Third occurrence of this exact calendar-month window (monthly-report,
// audit-report, now blog-post-draft) - extracted per the repo's own
// "repeated shape -> extract a shared helper" convention rather than
// pasting a fourth copy.
// The health score runs daily, so it scores a rolling window, not a calendar month: the 28 days ending
// three days ago. Search Console data for the last three days is not final, and counting those days
// would make every recent period look like a fall against the complete period before it.
export function recentDaysRange(now: Date = new Date(), days = 28, lagDays = 3): { periodStart: string; periodEnd: string } {
  const day = 24 * 60 * 60 * 1000;
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - lagDays * day;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { periodStart: iso(end - (days - 1) * day), periodEnd: iso(end) };
}

function previousMonthRange(): { periodStart: string; periodEnd: string } {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const prevMonthFirstDay = new Date(Date.UTC(year, month - 1, 1));
  const prevMonthLastDay = new Date(Date.UTC(year, month, 0));
  return {
    periodStart: prevMonthFirstDay.toISOString().slice(0, 10),
    periodEnd: prevMonthLastDay.toISOString().slice(0, 10),
  };
}

export function createDefaultRegistry(): TaskRegistry {
  return {
    "health-score": {
      module: healthScoreTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...recentDaysRange() };
      },
    },
    "gsc-health": {
      module: gscHealthTask,
      prepareInput: async (trx, tenantId, runId) => {
        const prop = await trx
          .selectFrom("tenant_properties")
          .selectAll()
          .where("tenant_id", "=", tenantId)
          .where("provider", "=", "gsc")
          .where("property_type", "=", "site_url")
          .executeTakeFirst();

        if (!prop) {
          throw new Error(
            `gsc-health: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        const dates: string[] = [];
        const now = new Date();
        for (let i = 0; i < 5; i++) {
          const d = new Date(now.getTime() - i * 86400000);
          dates.push(d.toISOString().slice(0, 10));
        }

        return {
          siteUrl: prop.property_id,
          runId,
          periodDates: dates,
        };
      },
    },
    // Which searches already show this site but sit off the first page: the "learning" behind Studio's article
    // suggestions. 28 day window ending 3 days ago (Search Console data is not final sooner).
    "gsc-query-opportunities": {
      module: gscQueryOpportunitiesTask,
      prepareInput: async (trx, tenantId, runId) => {
        const prop = await getProperty(trx, tenantId, "gsc", "site_url");
        if (!prop) {
          throw new Error(`gsc-query-opportunities: tenant ${tenantId} has no GSC site_url property configured`);
        }
        const brand = await getProperty(trx, tenantId, "brand", "name");
        const site = await getProperty(trx, tenantId, "site", "base_url");
        const terms = brand ? parseList(brand.property_id) : [];
        try {
          // "www.edunews.today" -> "edunews": people searching the brand are not looking for a topic
          if (site) terms.push(new URL(site.property_id).hostname.replace(/^www\./, "").split(".")[0] ?? "");
        } catch { /* an unparseable base URL just means no domain term */ }
        const end = new Date(Date.now() - 3 * 86400000);
        const start = new Date(end.getTime() - 27 * 86400000);
        return {
          siteUrl: prop.property_id,
          runId,
          startDate: start.toISOString().slice(0, 10),
          endDate: end.toISOString().slice(0, 10),
          brandTerms: terms.filter(Boolean),
        };
      },
    },
    "gsc-technical-health": {
      module: gscTechnicalHealthTask,
      prepareInput: async (trx, tenantId, runId) => {
        const prop = await getProperty(trx, tenantId, "gsc", "site_url");
        if (!prop) {
          throw new Error(
            `gsc-technical-health: tenant ${tenantId} has no GSC site_url property configured`
          );
        }
        // siteUrl stays the GSC identifier (correct for the API call itself),
        // but the page being inspected must be a real URL, not the site
        // identifier - "sc-domain:example.com" is not an inspectable page.
        const baseUrl = await requireBaseUrl(trx, tenantId, "gsc-technical-health");

        return {
          siteUrl: prop.property_id,
          runId,
          urlsToInspect: [baseUrl],
        };
      },
    },
    "ai-crawler-audit": {
      module: aiCrawlerAuditTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "ai-crawler-audit");
        return {
          siteUrl: baseUrl,
          runId,
        };
      },
    },
    "ga4-analysis": {
      module: ga4AnalysisTask,
      prepareInput: async (trx, tenantId, runId) => {
        const prop = await trx
          .selectFrom("tenant_properties")
          .selectAll()
          .where("tenant_id", "=", tenantId)
          .where("provider", "=", "ga4")
          .where("property_type", "=", "property_id")
          .executeTakeFirst();

        if (!prop) {
          throw new Error(
            `ga4-analysis: tenant ${tenantId} has no GA4 property_id property configured`
          );
        }

        const dates: string[] = [];
        const now = new Date();
        for (let i = 0; i < 5; i++) {
          const d = new Date(now.getTime() - i * 86400000);
          dates.push(d.toISOString().slice(0, 10));
        }

        return {
          propertyId: prop.property_id,
          runId,
          periodDates: dates,
        };
      },
    },
    "psi-cwv": {
      module: psiCwvTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "psi-cwv");
        return {
          url: baseUrl,
          runId,
        };
      },
    },
    "schema-validation": {
      module: schemaValidationTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "schema-validation");
        return {
          urls: [baseUrl],
          runId,
        };
      },
    },
    "ai-discovery-files-audit": {
      module: aiDiscoveryFilesAuditTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "ai-discovery-files-audit");
        return {
          baseUrl,
          runId,
        };
      },
    },
    "sitemap-review": {
      module: sitemapReviewTask,
      prepareInput: async (trx, tenantId, runId) => {
        const prop = await getProperty(trx, tenantId, "gsc", "site_url");
        if (!prop) {
          throw new Error(
            `sitemap-review: tenant ${tenantId} has no GSC site_url property configured`
          );
        }
        const baseUrl = await requireBaseUrl(trx, tenantId, "sitemap-review");
        // Optional override: sites whose sitemap isn't /sitemap.xml (e.g. Astro's
        // /sitemap-index.xml) declare it in robots.txt; the task defaults to /sitemap.xml.
        const sitemap = await getProperty(trx, tenantId, "site", "sitemap_url");

        return {
          siteUrl: prop.property_id,
          baseUrl,
          sitemapUrl: sitemap?.property_id,
          runId,
        };
      },
    },
    "image-alt-audit": {
      module: imageAltAuditTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "image-alt-audit");
        return {
          siteUrl: baseUrl,
          runId,
        };
      },
    },
    "internal-linking-audit": {
      module: internalLinkingAuditTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "internal-linking-audit");
        return {
          siteUrl: baseUrl,
          runId,
        };
      },
    },
    "monthly-report": {
      module: monthlyReportTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },
    "audit-report": {
      module: auditReportTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },
    "blog-post-draft": {
      module: blogPostDraftTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },
    // Drains the article requests people make in Studio (see migration 0025). Runs on every tick (hourly
    // cadence); it reads its own queue, so the only input is the run id.
    "article-writer": {
      module: articleWriterTask,
      prepareInput: async (_trx, _tenantId, runId) => ({ runId }),
    },
    "keyword-research": {
      module: keywordResearchTask,
      prepareInput: async (trx, tenantId, runId) => {
        const keywords = await requireTargetKeywords(trx, tenantId, "keyword-research");
        const { locationCode, languageCode } = await requireLocale(trx, tenantId, "keyword-research");
        return { keywords, locationCode, languageCode, runId };
      },
    },
    "backlink-audit": {
      module: backlinkAuditTask,
      prepareInput: async (trx, tenantId, runId) => {
        const target = await requireBaseUrl(trx, tenantId, "backlink-audit");
        const competitorDomains = await requireCompetitorDomains(trx, tenantId);
        return { target, competitorDomains, runId };
      },
    },
    "on-page-content-health": {
      module: onPageContentHealthTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },
    "direct-answer-optimization": {
      module: directAnswerOptimizationTask,
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId, ...previousMonthRange() };
      },
    },
    "schema-generation": {
      module: schemaGenerationTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "schema-generation");
        return { baseUrl, runId };
      },
    },
    "rank-tracking": {
      module: rankTrackingTask,
      prepareInput: async (trx, tenantId, runId) => {
        const keywords = await requireTargetKeywords(trx, tenantId, "rank-tracking");
        const { locationCode, languageCode } = await requireLocale(trx, tenantId, "rank-tracking");
        const baseUrl = await requireBaseUrl(trx, tenantId, "rank-tracking");
        // rank-tracking matches a SERP result's bare domain, not a full URL -
        // reuses the same base_url property every crawl/fetch task already
        // requires, just narrowed to its hostname.
        const siteDomain = new URL(baseUrl).hostname;
        return { keywords, locationCode, languageCode, siteDomain, runId };
      },
    },
    "trusted-source-discovery": {
      module: trustedSourceDiscoveryTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "trusted-source-discovery");
        const brand = await getProperty(trx, tenantId, "brand", "name");
        const kw = await getProperty(trx, tenantId, "seo", "target_keywords");
        return { runId, baseUrl, brandName: brand ? parseList(brand.property_id)[0] : undefined, keywords: kw ? parseList(kw.property_id) : [] };
      },
    },
    "ai-citation-setup-suggestion": {
      module: aiCitationSetupSuggestionTask,
      prepareInput: async (trx, tenantId, runId) => {
        const baseUrl = await requireBaseUrl(trx, tenantId, "ai-citation-setup-suggestion");

        let brandName: string | undefined;
        const brandProp = await getProperty(trx, tenantId, "brand", "name");
        if (brandProp) {
           brandName = (parseList(brandProp.property_id)[0] ?? "");
        }

        return { baseUrl, brandName, runId };
      },
    },
    "ai-citation-tracking": {
      module: aiCitationTrackingTask,
      prepareInput: async (trx, tenantId, runId) => {
        const platforms = await requireTrackedPlatforms(trx, tenantId, "ai-citation-tracking");
        const prompts = await requireTrackedPrompts(trx, tenantId, "ai-citation-tracking");

        const baseUrl = await requireBaseUrl(trx, tenantId, "ai-citation-tracking");
        const siteDomain = new URL(baseUrl).hostname;
        const competitorDomains = await requireCompetitorDomains(trx, tenantId);
        const competitorNames = await requireCompetitorNames(trx, tenantId);
        const brandNames = await requireBrandNames(trx, tenantId);

        return { platforms, prompts, siteDomain, competitorDomains, competitorNames, brandNames, runId };
      },
    },
    "competitor-serp-benchmark": {
      module: competitorSerpBenchmarkTask,
      prepareInput: async (trx, tenantId, runId) => {
        const keywords = await requireTargetKeywords(trx, tenantId, "competitor-serp-benchmark");
        const { locationCode, languageCode } = await requireLocale(trx, tenantId, "competitor-serp-benchmark");
        const baseUrl = await requireBaseUrl(trx, tenantId, "competitor-serp-benchmark");
        const siteDomain = new URL(baseUrl).hostname;
        const competitorDomains = await requireCompetitorDomains(trx, tenantId);
        return { keywords, locationCode, languageCode, siteDomain, competitorDomains, runId };
      },
    },
    "page-speed-recommendations": {
      module: pageSpeedRecommendationsTask,
      // No property lookup needed - it reads the tenant's own psi-cwv
      // metrics already in the DB, not an external source.
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId };
      },
    },
    "internal-linking-remediation": {
      module: internalLinkingRemediationTask,
      // Same shape as page-speed-recommendations - reads the tenant's own
      // unresolved internal-linking-audit findings already in the DB, no
      // property lookup needed.
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId };
      },
    },
    "backlink-list": {
      module: backlinkListTask,
      // Same target lookup as backlink-audit - both need a real fetchable
      // base URL, not the GSC site identifier.
      prepareInput: async (trx, tenantId, runId) => {
        const target = await requireBaseUrl(trx, tenantId, "backlink-list");
        return { target, runId };
      },
    },
    "alt-text-generation": {
      module: altTextGenerationTask,
      // Same shape as internal-linking-remediation - reads the tenant's own
      // unresolved image-alt-audit findings already in the DB, no property
      // lookup needed.
      prepareInput: async (_trx, _tenantId, runId) => {
        return { runId };
      },
    },
    "competitor-battlecards": {
      module: competitorBattlecardsTask,
      prepareInput: async (trx, tenantId, runId) => {
        const brandNames = await requireBrandNames(trx, tenantId);
        const competitorDomains = await requireCompetitorDomains(trx, tenantId);
        const competitorNames = await requireCompetitorNames(trx, tenantId);
        const baseUrl = await requireBaseUrl(trx, tenantId, "competitor-battlecards");
        const siteDomain = new URL(baseUrl).hostname;

        return { brandNames, competitorDomains, competitorNames, siteDomain, runId };
      },
    },
  };
}
