import { createDb, withTenant } from "./client.js";

export async function runSeed(
  connectionString: string,
  demoSiteUrl: string,
  demoGa4PropertyId: string = "demo_ga4_property",
  // Defaults to demoSiteUrl itself - correct whenever demoSiteUrl is already
  // a real URL (the books.toscrape.com default, most non-domain-property
  // sites). Only needs overriding when demoSiteUrl is a GSC-only identifier
  // with no http(s):// form at all (a domain property, "sc-domain:...").
  demoBaseUrl: string = demoSiteUrl,
  // DataForSEO location_code/language_code - Google/AI-engine results are
  // locale-dependent, so this is a real per-tenant setting, not a constant.
  // 2840/en (United States) is only the seed script's own placeholder
  // default, not a product default - set explicitly per real tenant at
  // onboarding.
  demoLocationCode: number = 2840,
  demoLanguageCode: string = "en",
  // Optional - comma-separated. Unset means keyword-research/competitor-
  // serp-benchmark simply aren't exercised (requireTargetKeywords throws a
  // clear error rather than silently running with nothing to search).
  demoTargetKeywords?: string,
  demoCompetitorDomains?: string
) {
  const db = createDb(connectionString);

  try {
    // 1. Ensure Demo Tenant exists
    const existingTenant = await db
      .selectFrom("tenants")
      .select("id")
      .where("name", "=", "Demo Tenant")
      .executeTakeFirst();

    let tenantId: string;
    if (existingTenant) {
      tenantId = existingTenant.id;
      // Locale was previously only ever set at creation - re-running seed
      // with a corrected DEMO_LOCATION_CODE/DEMO_LANGUAGE_CODE silently had
      // no effect on an already-existing tenant. Real gap: edunews.today's
      // own demo tenant sat on the 2840/US placeholder for days after
      // onboarding a genuinely India-focused site, because nothing ever
      // re-applied a changed env var to the existing row.
      await db
        .updateTable("tenants")
        .set({
          default_location_code: demoLocationCode,
          default_language_code: demoLanguageCode,
        })
        .where("id", "=", tenantId)
        .execute();
    } else {
      const newTenant = await db
        .insertInto("tenants")
        .values({
          name: "Demo Tenant",
          default_location_code: demoLocationCode,
          default_language_code: demoLanguageCode,
          // Paid (Tier C) tasks are gated on these (apps/runner/src/spend-gate.ts); a new demo brand
          // starts with a small budget so its weekly paid tasks run. Existing tenants are never changed.
          tier_c_enabled: true,
          tier_c_monthly_task_runs: 20,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      tenantId = newTenant.id;
    }

    await withTenant(db, tenantId, async (trx) => {
      // 2. Ensure tenant properties exist
      // GSC site_url
      await trx
        .insertInto("tenant_properties")
        .values({
          tenant_id: tenantId,
          provider: "gsc",
          property_type: "site_url",
          property_id: demoSiteUrl,
        })
        .onConflict((oc) =>
          oc.columns(["tenant_id", "provider", "property_type", "property_id"]).doNothing()
        )
        .execute();

      // GA4 property_id (needed by ga4-analysis task). Unlike GSC (which can
      // legitimately hold multiple site_url rows per tenant), ga4-analysis's
      // prepareInput reads this back with .executeTakeFirst() and no
      // ordering - it assumes exactly one row. property_id is part of this
      // table's UNIQUE constraint though, so onConflict(doNothing) on the
      // full column set would INSERT a second row (not update) the moment
      // demoGa4PropertyId changes between runs, leaving two candidate rows
      // and a non-deterministic pick. Delete-then-insert keeps "one GA4
      // property per tenant" true regardless of how the value changes.
      await trx
        .deleteFrom("tenant_properties")
        .where("tenant_id", "=", tenantId)
        .where("provider", "=", "ga4")
        .where("property_type", "=", "property_id")
        .execute();

      await trx
        .insertInto("tenant_properties")
        .values({
          tenant_id: tenantId,
          provider: "ga4",
          property_type: "property_id",
          property_id: demoGa4PropertyId,
        })
        .execute();

      // Real, fetchable base URL - separate from the GSC site_url above,
      // which for a domain property (e.g. "sc-domain:example.com") isn't a
      // URL at all. Every task that actually crawls/fetches the site
      // (crawler, PSI, schema validation, sitemap.xml) needs this instead.
      // Same delete-then-insert reasoning as GA4 above - one base_url per
      // tenant, not one more row every time the value changes.
      await trx
        .deleteFrom("tenant_properties")
        .where("tenant_id", "=", tenantId)
        .where("provider", "=", "site")
        .where("property_type", "=", "base_url")
        .execute();

      await trx
        .insertInto("tenant_properties")
        .values({
          tenant_id: tenantId,
          provider: "site",
          property_type: "base_url",
          property_id: demoBaseUrl,
        })
        .execute();

      // Target keywords + named competitors - same delete-then-insert
      // reasoning as GA4/base_url above (one row per tenant, not one more
      // every time the value changes). Optional: skip entirely when unset
      // rather than seed an empty string, which would satisfy
      // requireTargetKeywords's existence check but produce a keyword list
      // of [""] after the split/filter.
      if (demoTargetKeywords) {
        await trx
          .deleteFrom("tenant_properties")
          .where("tenant_id", "=", tenantId)
          .where("provider", "=", "seo")
          .where("property_type", "=", "target_keywords")
          .execute();

        await trx
          .insertInto("tenant_properties")
          .values({
            tenant_id: tenantId,
            provider: "seo",
            property_type: "target_keywords",
            property_id: demoTargetKeywords,
          })
          .execute();
      }

      if (demoCompetitorDomains) {
        await trx
          .deleteFrom("tenant_properties")
          .where("tenant_id", "=", tenantId)
          .where("provider", "=", "seo")
          .where("property_type", "=", "competitor_domains")
          .execute();

        await trx
          .insertInto("tenant_properties")
          .values({
            tenant_id: tenantId,
            provider: "seo",
            property_type: "competitor_domains",
            property_id: demoCompetitorDomains,
          })
          .execute();
      }

      await trx
        .deleteFrom("tenant_properties")
        .where("tenant_id", "=", tenantId)
        .where("provider", "=", "ai")
        .where("property_type", "in", ["tracked_platforms", "tracked_prompts"])
        .execute();

      await trx
        .insertInto("tenant_properties")
        .values([
          {
            tenant_id: tenantId,
            provider: "ai",
            property_type: "tracked_platforms",
            property_id: "chatgpt, claude, perplexity, google-ai-mode",
          },
          {
            tenant_id: tenantId,
            provider: "ai",
            property_type: "tracked_prompts",
            property_id: "What is the best seo software?, Review 3eo",
          }
        ])
        .execute();

      // 3. Ensure all 13 tasks exist in tasks table (comment previously said
      // "11" and was already stale before this addition - never updated when
      // blog-post-draft became the 12th; fixed now while touching this list.
      const allTasks = [
        { task_id: "gsc-health", tracker_id: "TSK-018", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        { task_id: "gsc-technical-health", tracker_id: "TSK-002", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        { task_id: "ai-crawler-audit", tracker_id: "TSK-001", tier: "A" as const, pillar: "AEO" as const, cadence: "daily" as const },
        { task_id: "ga4-analysis", tracker_id: "TSK-019", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        { task_id: "psi-cwv", tracker_id: "TSK-021", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        { task_id: "schema-validation", tracker_id: "TSK-004", tier: "A" as const, pillar: "AEO" as const, cadence: "daily" as const },
        // New scope beyond the original 29-task tracker, added 2026-09-07 per
        // the real Manuworks deploy-ready file-suite reference (see project
        // memory) - TSK-030 is the next free tracker id (highest prior: 024).
        { task_id: "ai-discovery-files-audit", tracker_id: "TSK-030", tier: "A" as const, pillar: "AEO" as const, cadence: "daily" as const },
        { task_id: "sitemap-review", tracker_id: "TSK-009", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        { task_id: "image-alt-audit", tracker_id: "TSK-007", tier: "A" as const, pillar: "AEO" as const, cadence: "daily" as const },
        { task_id: "internal-linking-audit", tracker_id: "TSK-010", tier: "A" as const, pillar: "SEO" as const, cadence: "daily" as const },
        // Deliverable modules - built since the first Jules batch, registered
        // in apps/runner/src/registry.ts, but never scheduled until now:
        // nothing ever triggered them. Monthly cadence matches what they
        // actually compile (a calendar-month reporting window).
        { task_id: "monthly-report", tracker_id: "TSK-024", tier: "A" as const, pillar: "Cross" as const, cadence: "monthly" as const },
        { task_id: "audit-report", tracker_id: "DEL-005", tier: "A" as const, pillar: "Cross" as const, cadence: "monthly" as const },
        // Registered + catalogued (migration 0019) but never scheduled, so no
        // health_score_* metrics ever existed and the web Overview showed
        // "no health-score run". Daily: it scores a rolling 28 days (see recentDaysRange in the runner's
        // registry), so the score on the Overview moves with the figures beside it.
        { task_id: "health-score", tracker_id: "TSK-036", tier: "A" as const, pillar: "Cross" as const, cadence: "daily" as const },
        // Drains the article requests people make in Studio. Hourly = every tick; with an empty queue it does nothing.
        { task_id: "article-writer", tracker_id: "TSK-039", tier: "B" as const, pillar: "SEO" as const, cadence: "hourly" as const },
        // Which searches already show the site but sit off the first page: feeds Studio's article suggestions.
        { task_id: "gsc-query-opportunities", tracker_id: "TSK-040", tier: "A" as const, pillar: "SEO" as const, cadence: "weekly" as const },
        // Learns which official sites the article writer may use as sources; once per brand, never overwrites a saved list.
        { task_id: "trusted-source-discovery", tracker_id: "TSK-041", tier: "B" as const, pillar: "SEO" as const, cadence: "monthly" as const },
      ];

      // blog-post-draft (DEL-001) is Tier B: it spends real Claude API
      // credits per run, unlike everything above. Registered in `tasks` so
      // it's a valid, runnable task_id, but deliberately left OUT of
      // allTasks/tenant_task_schedules below - auto-cadencing a
      // money-spending task isn't this seed script's call to make. Add a
      // tenant_task_schedules row for it once a cadence is actually decided.
      const registeredOnlyTasks = [
        { task_id: "blog-post-draft", tracker_id: "DEL-001", tier: "B" as const, pillar: "Cross" as const },
      ];

      for (const task of [...allTasks, ...registeredOnlyTasks]) {
        // tasks table has no cadence column - that belongs to
        // tenant_task_schedules only. Pick just what this table has.
        await trx
          .insertInto("tasks")
          .values({
            task_id: task.task_id,
            tracker_id: task.tracker_id,
            tier: task.tier,
            pillar: task.pillar,
          })
          .onConflict((oc) => oc.column("task_id").doNothing())
          .execute();
      }

      // 4. Upsert tenant_task_schedules
      const now = new Date(Date.now() - 5000); // 5 seconds in the past

      for (const task of allTasks) {
        await trx
          .insertInto("tenant_task_schedules")
          .values({
            tenant_id: tenantId,
            task_id: task.task_id,
            cadence: task.cadence,
            timezone: "UTC",
            next_run_at: now,
          })
          .onConflict((oc) =>
            oc.columns(["tenant_id", "task_id"]).doUpdateSet({
              next_run_at: now,
            })
          )
          .execute();
      }
    });
  } finally {
    await db.destroy();
  }
}
