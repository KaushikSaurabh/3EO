import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import {
  gscHealthTask,
  gscTechnicalHealthTask,
  aiCrawlerAuditTask,
  ga4AnalysisTask,
  psiCwvTask,
  schemaValidationTask,
  sitemapReviewTask,
  imageAltAuditTask,
  internalLinkingAuditTask,
  monthlyReportTask,
  auditReportTask,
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

export function createDefaultRegistry(): TaskRegistry {
  return {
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
    "gsc-technical-health": {
      module: gscTechnicalHealthTask,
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
            `gsc-technical-health: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          siteUrl: prop.property_id,
          runId,
          urlsToInspect: [prop.property_id],
        };
      },
    },
    "ai-crawler-audit": {
      module: aiCrawlerAuditTask,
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
            `ai-crawler-audit: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          siteUrl: prop.property_id,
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
        const prop = await trx
          .selectFrom("tenant_properties")
          .selectAll()
          .where("tenant_id", "=", tenantId)
          .where("provider", "=", "gsc")
          .where("property_type", "=", "site_url")
          .executeTakeFirst();

        if (!prop) {
          throw new Error(
            `psi-cwv: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          url: prop.property_id,
          runId,
        };
      },
    },
    "schema-validation": {
      module: schemaValidationTask,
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
            `schema-validation: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          urls: [prop.property_id],
          runId,
        };
      },
    },
    "sitemap-review": {
      module: sitemapReviewTask,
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
            `sitemap-review: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          siteUrl: prop.property_id,
          runId,
        };
      },
    },
    "image-alt-audit": {
      module: imageAltAuditTask,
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
            `image-alt-audit: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          siteUrl: prop.property_id,
          runId,
        };
      },
    },
    "internal-linking-audit": {
      module: internalLinkingAuditTask,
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
            `internal-linking-audit: tenant ${tenantId} has no GSC site_url property configured`
          );
        }

        return {
          siteUrl: prop.property_id,
          runId,
        };
      },
    },
    "monthly-report": {
      module: monthlyReportTask,
      prepareInput: async (trx, tenantId, runId) => {
        const now = new Date();
        const year = now.getUTCFullYear();
        const month = now.getUTCMonth();
        const prevMonthFirstDay = new Date(Date.UTC(year, month - 1, 1));
        const prevMonthLastDay = new Date(Date.UTC(year, month, 0));

        return {
          runId,
          periodStart: prevMonthFirstDay.toISOString().slice(0, 10),
          periodEnd: prevMonthLastDay.toISOString().slice(0, 10),
        };
      },
    },
    "audit-report": {
      module: auditReportTask,
      prepareInput: async (trx, tenantId, runId) => {
        const now = new Date();
        const year = now.getUTCFullYear();
        const month = now.getUTCMonth();
        const prevMonthFirstDay = new Date(Date.UTC(year, month - 1, 1));
        const prevMonthLastDay = new Date(Date.UTC(year, month, 0));

        return {
          runId,
          periodStart: prevMonthFirstDay.toISOString().slice(0, 10),
          periodEnd: prevMonthLastDay.toISOString().slice(0, 10),
        };
      },
    },
  };
}
