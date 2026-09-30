import { Kysely } from "kysely";
import { Database, withTenant } from "@3eo/db";

export interface OverviewData {
  findings: Array<{
    id: string;
    finding_type: string;
    severity: string;
    entity_url: string | null;
    task_id: string;
    pillar: string;
    first_seen_at: Date;
  }>;
  metrics: Array<{
    id: string | number;
    metric_key: string;
    value: string;
    period_date: string;
    observed_at: Date;
  }>;
  artifacts: Array<{
    id: string;
    kind: string;
    status: string;
    generated_at: Date;
  }>;
}

export async function fetchOverviewData(db: Kysely<Database>, tenantId: string): Promise<OverviewData> {
  return withTenant(db, tenantId, async (trx) => {
    const findingsRows = await trx
      .selectFrom("findings")
      .innerJoin("tasks", "tasks.task_id", "findings.task_id")
      .select([
        "findings.id",
        "findings.finding_type",
        "findings.severity",
        "findings.entity_url",
        "findings.task_id",
        "tasks.pillar",
        "findings.first_seen_at"
      ])
      .where("findings.resolved_at", "is", null)
      .orderBy("findings.first_seen_at", "desc")
      .limit(50)
      .execute();

    const metricsRows = await trx
      .selectFrom("metrics")
      .select(["id", "metric_key", "value", "period_date", "observed_at"])
      .where("metric_key", "in", ["gsc_clicks", "gsc_impressions"])
      .orderBy("period_date", "asc")
      .execute();

    const artifactsRows = await trx
      .selectFrom("artifacts")
      .select(["id", "kind", "status", "generated_at"])
      .orderBy("generated_at", "desc")
      .limit(10)
      .execute();

    return {
      findings: findingsRows,
      metrics: metricsRows,
      artifacts: artifactsRows,
    };
  });
}
