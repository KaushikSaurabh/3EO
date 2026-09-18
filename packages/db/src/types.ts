import type { ColumnType, Generated } from "kysely";

export interface Database {
  tenants: {
    id: Generated<string>;
    name: string;
    created_at: Generated<Date>;
    // DataForSEO's own location_code/language_code scheme - see
    // migrations/0006_tenant_locale.sql for why this lives here, not
    // tenant_properties.
    default_location_code: Generated<number>;
    default_language_code: Generated<string>;
    suspend_at: ColumnType<Date | null, string | Date | null, string | Date | null>;
  };
  tenant_properties: {
    id: Generated<string>;
    tenant_id: string;
    provider: string;
    property_type: string;
    property_id: string;
    verified_at: Date | null;
  };
  tasks: {
    task_id: string;
    tracker_id: string;
    tier: "A" | "B" | "C";
    pillar: "SEO" | "AEO" | "GEO" | "Cross";
  };
  tenant_task_schedules: {
    id: Generated<string>;
    tenant_id: string;
    task_id: string;
    cadence: "daily" | "weekly" | "monthly";
    timezone: Generated<string>;
    next_run_at: Date;
    last_run_at: Date | null;
  };
  runs: {
    id: Generated<string>;
    tenant_id: string;
    cadence: string;
    trigger_source: "cron" | "manual";
    status: Generated<"running" | "succeeded" | "failed">;
    started_at: Generated<Date>;
    finished_at: Date | null;
  };
  job_run_steps: {
    id: Generated<string>;
    tenant_id: string;
    run_id: string;
    task_id: string;
    step_name: string;
    idempotency_key: string;
    status: Generated<"pending" | "running" | "succeeded" | "failed">;
    attempts: Generated<number>;
    last_error: string | null;
    result: ColumnType<unknown, string | Record<string, unknown> | unknown | null, string | Record<string, unknown> | unknown | null>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
  metrics: {
    id: Generated<number>;
    tenant_id: string;
    task_id: string;
    run_id: string;
    metric_key: string;
    dimensions: ColumnType<Record<string, unknown>, string, string>;
    dimensions_hash: string;
    value: string; // NUMERIC comes back as string from node-postgres by default
    period_date: ColumnType<string, string, string>; // DATE as ISO string
    observed_at: Generated<Date>;
  };
  findings: {
    id: Generated<string>;
    tenant_id: string;
    task_id: string;
    run_id: string;
    finding_type: string;
    severity: string;
    entity_url: string | null;
    detail: ColumnType<Record<string, unknown>, string, string>;
    first_seen_at: Generated<Date>;
    last_seen_at: Generated<Date>;
    resolved_at: Date | null;
  };
  artifacts: {
    id: Generated<string>;
    tenant_id: string;
    run_id: string;
    kind: string;
    period_start: ColumnType<string, string, string>;
    period_end: ColumnType<string, string, string>;
    storage_ref: string;
    generated_at: Generated<Date>;
    content: string | null;
    status: Generated<"pending_review" | "lint_failed" | "approved">;
    attempt_count: Generated<number>;
    lint_output: string | null;
    approved_at: Date | null;
  };
  usage_ledger: {
    id: Generated<number>;
    tenant_id: string;
    source: "dataforseo" | "llm" | "elmo";
    cost_usd: string;
    occurred_at: Generated<Date>;
  };
}
