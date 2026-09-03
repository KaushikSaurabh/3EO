import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import { withTenant } from "@3eo/db";

export interface StatusData {
  runs: Array<{
    id: string;
    tenant_id: string;
    cadence: string;
    trigger_source: string;
    status: string;
    started_at: Date;
    finished_at: Date | null;
  }>;
  steps: Array<{
    id: string;
    run_id: string;
    tenant_id: string;
    task_id: string;
    step_name: string;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: Date;
  }>;
  findings: Array<{
    id: string;
    tenant_id: string;
    task_id: string;
    run_id: string | null;
    finding_type: string;
    severity: string;
    entity_url: string | null;
    detail: unknown;
    first_seen_at: Date;
    last_seen_at: Date;
    resolved_at: Date | null;
  }>;
  metrics: Array<{
    id: string | number;
    tenant_id: string;
    task_id: string;
    run_id: string | null;
    metric_key: string;
    dimensions: unknown;
    value: string | number;
    period_date: string | Date;
    observed_at: Date;
  }>;
}

export async function fetchStatusData(db: Kysely<Database>, limit = 50): Promise<StatusData> {
  const tenants = await db.selectFrom("tenants").select("id").execute();

  if (tenants.length === 0) {
    return {
      runs: [],
      steps: [],
      findings: [],
      metrics: [],
    };
  }

  const tenantResults = await Promise.all(
    tenants.map((t) =>
      withTenant(db, t.id, async (trx) => {
        const [runs, steps, findings, metrics] = await Promise.all([
          trx.selectFrom("runs").selectAll().orderBy("started_at", "desc").limit(limit).execute(),
          trx.selectFrom("job_run_steps").selectAll().orderBy("created_at", "desc").limit(limit).execute(),
          trx.selectFrom("findings").selectAll().orderBy("first_seen_at", "desc").limit(limit).execute(),
          trx.selectFrom("metrics").selectAll().orderBy("observed_at", "desc").limit(limit).execute(),
        ]);
        return { runs, steps, findings, metrics };
      })
    )
  );

  const allRuns = tenantResults
    .flatMap((r) => r.runs)
    .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())
    .slice(0, limit);

  const allSteps = tenantResults
    .flatMap((r) => r.steps)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit);

  const allFindings = tenantResults
    .flatMap((r) => r.findings)
    .sort((a, b) => new Date(b.first_seen_at).getTime() - new Date(a.first_seen_at).getTime())
    .slice(0, limit);

  const allMetrics = tenantResults
    .flatMap((r) => r.metrics)
    .sort((a, b) => new Date(b.observed_at).getTime() - new Date(a.observed_at).getTime())
    .slice(0, limit);

  return {
    runs: allRuns as StatusData["runs"],
    steps: allSteps as StatusData["steps"],
    findings: allFindings as StatusData["findings"],
    metrics: allMetrics as unknown as StatusData["metrics"],
  };
}
