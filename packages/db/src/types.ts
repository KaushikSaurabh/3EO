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
    // migrations/0023_organizations_and_membership.sql - brand = tenant;
    // organization_id is a new parent boundary, nullable until Phase 2
    // onboarding actually assigns one (the real pilot tenant has none).
    organization_id: string | null;
    reporting_timezone: Generated<string>;
    tier_c_enabled: Generated<boolean>;
    tier_c_monthly_budget_usd: Generated<string>; // DEPRECATED (0028): no longer read; the cap is tier_c_monthly_task_runs
    // migrations/0028: paid (Tier C) task runs allowed per calendar month (UTC).
    tier_c_monthly_task_runs: Generated<number>;
    // migrations/0025: how many articles this brand may request per calendar month (UTC).
    monthly_article_cap: Generated<number>;
    // migrations/0026: offboarding. NULL = active; once this moment passes, scheduled tasks stop (data is kept).
    suspend_at: Date | null;
  };
  organizations: {
    id: Generated<string>;
    name: string;
    created_at: Generated<Date>;
  };
  users: {
    id: Generated<string>;
    email: string;
    name: string | null;
    auth_provider: string | null;
    external_id: string | null;
    default_timezone: Generated<string>;
    // DB defaults to '{}' - optional on insert, unlike findings.detail/
    // metrics.dimensions which always require an explicit value.
    notification_preferences: ColumnType<Record<string, unknown>, string | undefined, string>;
    created_at: Generated<Date>;
  };
  organization_members: {
    id: Generated<string>;
    organization_id: string;
    user_id: string;
    role: "owner" | "admin" | "editor" | "viewer";
    created_at: Generated<Date>;
  };
  member_brand_access: {
    id: Generated<string>;
    organization_member_id: string;
    tenant_id: string;
    created_at: Generated<Date>;
  };
  organization_invites: {
    id: Generated<string>;
    organization_id: string;
    email: string;
    role: "owner" | "admin" | "editor" | "viewer";
    invited_by: string;
    token: string;
    created_at: Generated<Date>;
    expires_at: Date;
    accepted_at: Date | null;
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
    cadence: "hourly" | "daily" | "weekly" | "monthly";
    timezone: Generated<string>;
    next_run_at: Date;
    last_run_at: Date | null;
  };
  runs: {
    id: Generated<string>;
    tenant_id: string;
    cadence: string;
    trigger_source: "cron" | "manual";
    status: Generated<"running" | "succeeded" | "failed" | "skipped">;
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
    // Who approved (migration 0024). Null for artifacts approved before sign-in existed.
    approved_by: string | null;
  };
  usage_ledger: {
    id: Generated<number>;
    tenant_id: string;
    source: "dataforseo" | "llm" | "elmo";
    cost_usd: string;
    occurred_at: Generated<Date>;
  };
  // migrations/0025: a person's choice of article topic, queued for the runner's article-writer task.
  article_requests: {
    id: Generated<string>;
    tenant_id: string;
    topic: string;
    topic_source: "suggested" | "custom";
    status: Generated<"requested" | "generating" | "done" | "failed" | "cancelled">;
    requested_by: string | null;
    requested_at: Generated<Date>;
    started_at: Date | null;
    finished_at: Date | null;
    artifact_id: string | null;
    error: string | null;
  };
}
