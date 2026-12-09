import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";

// Which task needs which stored setting. Derived from apps/runner/src/registry.ts
// (prepareInput of each task) on 2026-12-07 - re-derive if a task's inputs change.
// A setting a task requires but the brand lacks makes that task unrunnable
// (registry throws), so "missing" here is a real readiness gap, never a score.
const BASE_URL_TASKS = [
  "gsc-technical-health", "ai-crawler-audit", "psi-cwv", "schema-validation", "ai-discovery-files-audit",
  "sitemap-review", "image-alt-audit", "internal-linking-audit", "backlink-audit", "schema-generation",
  "rank-tracking", "ai-citation-setup-suggestion", "ai-citation-tracking", "competitor-serp-benchmark",
  "backlink-list", "competitor-battlecards",
];

export interface ConfigItem {
  provider: string;
  type: string;
  label: string;
  // optional: no task needs it to run. soft: the registry returns an empty list
  // instead of throwing, so tasks still run but with reduced scope. Neither blocks.
  optional?: boolean;
  soft?: boolean;
  usedBy: string[];
}

export const CONFIG_ITEMS: ConfigItem[] = [
  { provider: "site", type: "base_url", label: "Website URL", usedBy: BASE_URL_TASKS },
  { provider: "site", type: "sitemap_url", label: "Sitemap URL", optional: true, usedBy: ["sitemap-review"] },
  { provider: "gsc", type: "site_url", label: "Search Console property", usedBy: ["gsc-health", "gsc-technical-health", "sitemap-review"] },
  { provider: "ga4", type: "property_id", label: "GA4 property", usedBy: ["ga4-analysis"] },
  { provider: "seo", type: "target_keywords", label: "Target keywords", usedBy: ["keyword-research", "rank-tracking", "competitor-serp-benchmark"] },
  { provider: "seo", type: "competitor_domains", label: "Competitor domains", soft: true, usedBy: ["ai-citation-tracking", "competitor-serp-benchmark", "competitor-battlecards"] },
  { provider: "brand", type: "name", label: "Brand names", usedBy: ["ai-citation-tracking", "competitor-battlecards"] },
  { provider: "content", type: "trusted_sources", label: "Trusted source sites", soft: true, usedBy: ["article-writer"] },
  { provider: "ai", type: "tracked_platforms", label: "AI platforms to track", usedBy: ["ai-citation-tracking"] },
  { provider: "ai", type: "tracked_prompts", label: "AI prompts to track", usedBy: ["ai-citation-tracking"] },
];

export interface ConfigRow extends ConfigItem {
  value: string | null;
  verifiedAt: Date | null;
}

export interface BrandSettings {
  name: string;
  organizationName: string | null;
  reportingTimezone: string;
  locationCode: number;
  languageCode: string;
  tierCEnabled: boolean;
  tierCMonthlyTaskRuns: number;
  tierCRunsThisMonth: number;
  /** When the brand was paused, or null while it is active. A date in the future is a planned stop. */
  pausedAt: Date | null;
  config: ConfigRow[];
  scheduledTasks: Array<{ task_id: string; cadence: string; next_run_at: Date | null; last_run_at: Date | null }>;
  spendThisMonth: Array<{ source: string; usd: string }>;
}

// Read-only snapshot of one brand (= tenant) for the settings page. Changes go through brand-admin.ts and brand-setup.ts.
export async function fetchBrandSettings(db: Kysely<Database>, tenantId: string): Promise<BrandSettings | null> {
  const tenant = await db
    .selectFrom("tenants")
    .select(["name", "organization_id", "reporting_timezone", "default_location_code", "default_language_code", "tier_c_enabled", "tier_c_monthly_task_runs", "suspend_at"])
    .where("id", "=", tenantId)
    .executeTakeFirst();
  if (!tenant) return null;

  const org = tenant.organization_id
    ? await db.selectFrom("organizations").select("name").where("id", "=", tenant.organization_id).executeTakeFirst()
    : undefined;

  return withTenant(db, tenantId, async (trx) => {
    const props = await trx.selectFrom("tenant_properties").select(["provider", "property_type", "property_id", "verified_at"]).where("tenant_id", "=", tenantId).execute();
    const config: ConfigRow[] = CONFIG_ITEMS.map((item) => {
      const hit = props.find((p) => p.provider === item.provider && p.property_type === item.type);
      return { ...item, value: hit?.property_id ?? null, verifiedAt: hit?.verified_at ?? null };
    });

    const scheduledTasks = await trx
      .selectFrom("tenant_task_schedules")
      .select(["task_id", "cadence", "next_run_at", "last_run_at"])
      .where("tenant_id", "=", tenantId)
      .orderBy("task_id")
      .execute();

    const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const spend = await trx
      .selectFrom("usage_ledger")
      .select(["source"])
      .select((eb) => eb.fn.sum<string>("cost_usd").as("usd"))
      .where("tenant_id", "=", tenantId)
      .where("occurred_at", ">=", monthStart)
      .groupBy("source")
      .execute();

    const paidRuns = await trx
      .selectFrom("job_run_steps")
      .innerJoin("tasks", "tasks.task_id", "job_run_steps.task_id")
      .select(sql<string>`count(distinct job_run_steps.run_id)`.as("n"))
      .where("job_run_steps.tenant_id", "=", tenantId)
      .where("tasks.tier", "=", "C")
      .where("job_run_steps.created_at", ">=", monthStart)
      .executeTakeFirstOrThrow();

    return {
      name: tenant.name,
      organizationName: org?.name ?? null,
      reportingTimezone: tenant.reporting_timezone,
      locationCode: tenant.default_location_code,
      languageCode: tenant.default_language_code,
      tierCEnabled: tenant.tier_c_enabled,
      pausedAt: tenant.suspend_at,
      tierCMonthlyTaskRuns: tenant.tier_c_monthly_task_runs,
      tierCRunsThisMonth: Number(paidRuns.n),
      config,
      scheduledTasks: scheduledTasks as BrandSettings["scheduledTasks"],
      spendThisMonth: spend.map((row) => ({ source: row.source, usd: String(row.usd ?? "0") })),
    };
  });
}
