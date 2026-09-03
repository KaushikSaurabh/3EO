import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import type { TaskModule } from "@3eo/tasks";
import { gscHealthTask, internalLinkingAuditTask } from "@3eo/tasks";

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
  };
}
