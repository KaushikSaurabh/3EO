import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";
import { withTenant } from "@3eo/db";

export interface StatusData {
  tenants: Array<{ id: string; name: string }>;
  selectedTenantId: string | null;
  summary?: {
    latestRun: { status: string; started_at: Date; finished_at: Date | null } | null;
    openFindingsBySeverity: Array<{ severity: string; count: number }>;
    pendingArtifactsCount: number;
  };
  runs: Array<{
    id: string;
    tenant_id: string;
    tenant_name: string;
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
    tenant_name: string;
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
    tenant_name: string;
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
    tenant_name: string;
    task_id: string;
    run_id: string | null;
    metric_key: string;
    dimensions: unknown;
    value: string | number;
    period_date: string | Date;
    observed_at: Date;
  }>;
  artifacts: Array<{
    id: string;
    tenant_id: string;
    tenant_name: string;
    run_id: string;
    kind: string;
    period_start: string | Date;
    period_end: string | Date;
    storage_ref: string;
    generated_at: Date;
    content: string | null;
    status: string;
    attempt_count: number;
    lint_output: string | null;
    approved_at: Date | null;
  }>;
}

export async function fetchStatusData(db: Kysely<Database>, limit = 50, tenantId: string | null = null): Promise<StatusData> {
  const allTenants = await db.selectFrom("tenants").select(["id", "name"]).execute();

  if (allTenants.length === 0) {
    return {
      tenants: [],
      selectedTenantId: tenantId,
      runs: [],
      steps: [],
      findings: [],
      metrics: [],
      artifacts: [],
    };
  }

  const targetTenants = tenantId ? allTenants.filter((t) => t.id === tenantId) : allTenants;

  let summary: StatusData["summary"] = undefined;

  const tenantResults = await Promise.all(
    targetTenants.map((t) =>
      withTenant(db, t.id, async (trx) => {
        const [runs, steps, findings, metrics, artifacts] = await Promise.all([
          trx.selectFrom("runs").selectAll().orderBy("started_at", "desc").limit(limit).execute(),
          trx.selectFrom("job_run_steps").selectAll().orderBy("created_at", "desc").limit(limit).execute(),
          trx.selectFrom("findings").selectAll().orderBy("first_seen_at", "desc").limit(limit).execute(),
          trx.selectFrom("metrics").selectAll().orderBy("observed_at", "desc").limit(limit).execute(),
          trx.selectFrom("artifacts").selectAll().orderBy("generated_at", "desc").limit(limit).execute(),
        ]);

        if (tenantId && t.id === tenantId) {
          const latestRun = runs.length > 0 ? { status: runs[0]!.status, started_at: runs[0]!.started_at, finished_at: runs[0]!.finished_at } : null;
          const openFindingsBySeverityRows = await trx
            .selectFrom("findings")
            .select(["severity", (eb) => eb.fn.count("id").as("count")])
            .where("resolved_at", "is", null)
            .groupBy("severity")
            .execute();

          const openFindingsBySeverity = openFindingsBySeverityRows.map((r) => ({
            severity: r.severity,
            count: Number(r.count),
          }));

          const pendingArtifactsRow = await trx
            .selectFrom("artifacts")
            .select((eb) => eb.fn.count("id").as("count"))
            .where("status", "in", ["pending_review", "lint_failed"])
            .executeTakeFirst();

          const pendingArtifactsCount = pendingArtifactsRow ? Number(pendingArtifactsRow.count) : 0;

          summary = {
            latestRun,
            openFindingsBySeverity,
            pendingArtifactsCount,
          };
        }

        return {
          runs: runs.map((r) => ({ ...r, tenant_name: t.name })),
          steps: steps.map((s) => ({ ...s, tenant_name: t.name })),
          findings: findings.map((f) => ({ ...f, tenant_name: t.name })),
          metrics: metrics.map((m) => ({ ...m, tenant_name: t.name })),
          artifacts: artifacts.map((a) => ({ ...a, tenant_name: t.name }))
        };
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

  const allArtifacts = tenantResults
    .flatMap((r) => r.artifacts)
    .sort((a, b) => new Date(b.generated_at).getTime() - new Date(a.generated_at).getTime())
    .slice(0, limit);

  return {
    tenants: allTenants,
    selectedTenantId: tenantId,
    summary,
    runs: allRuns as StatusData["runs"],
    steps: allSteps as StatusData["steps"],
    findings: allFindings as StatusData["findings"],
    metrics: allMetrics as unknown as StatusData["metrics"],
    artifacts: allArtifacts as unknown as StatusData["artifacts"],
  };
}
