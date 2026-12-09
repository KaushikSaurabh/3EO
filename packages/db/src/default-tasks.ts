// The checks every brand runs once its checks are started, and how often. One list, used by the seed
// script and by the app's "Start checks", so the two can never drift apart. Paid research checks are not
// here: they are switched on separately.
export const DEFAULT_TASKS = [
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
