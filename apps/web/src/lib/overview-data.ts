import { sql, type Kysely } from "kysely";
// Deep import, not the "@3eo/db" barrel - see src/lib/db.ts's comment.
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
// The one catalogue of plain-language issue titles (also used by the audit report).
import { ISSUE_CATALOG, humanizeKey } from "@3eo/tasks/src/audit-report/issue-catalog.js";
import type { MetricPoint } from "./metrics-data";
import { NOT_ISSUES, PAID_DATA_LIVE, checkFor } from "./activity-data";

const PERIOD_DAYS = 28;
const PILLARS = ["SEO", "AEO", "GEO"] as const;
export type Pillar = (typeof PILLARS)[number];

export interface PeriodFigure { current: number; previous: number | null }
export interface OverviewData {
  tenant: { id: string; name: string };
  health: {
    overall: number | null;
    asOf: string | null;
    // heldBackBy: the weakest of the three things the score is built from, in plain words, or null when none is weak.
    // limited: the score for this area rests on data that is mostly out of date.
    // parts: the three figures the area's score is built from, each out of 100. null when any is missing.
    pillars: Array<{ pillar: Pillar; score: number | null; heldBackBy: string | null; limited: boolean; parts: ScoreParts | null }>;
  };
  // Google Search figures for the latest 28 days of data against the 28 before. null when there is no data yet.
  search: { impressions: PeriodFigure; clicks: PeriodFigure; position: PeriodFigure; through: string } | null;
  impressionsSeries: MetricPoint[];
  pageSpeed: number | null; // mobile, latest, out of 100
  pageSpeedAsOf: string | null;
  openIssues: number;
  // why and fix come from the issue catalogue; null for a kind of issue it does not describe (no invented advice).
  topIssues: Array<{ type: string; title: string; why: string | null; fix: string | null; count: number; urgent: boolean; area: string; href: string | null }>;
  latestReport: { id: string; periodStart: string } | null;
}

/** Latest 28 daily points against the 28 before. `average` for figures that are not totals (position). */
export function periodFigure(series: MetricPoint[], average = false): PeriodFigure | null {
  const values = [...series].sort((a, b) => b.period_date.localeCompare(a.period_date)).map((p) => Number(p.value)).filter(Number.isFinite);
  if (!values.length) return null;
  const total = (part: number[]) => part.reduce((sum, v) => sum + v, 0) / (average ? part.length : 1);
  const before = values.slice(PERIOD_DAYS, PERIOD_DAYS * 2);
  // A shorter earlier period would make any comparison look like growth.
  return { current: total(values.slice(0, PERIOD_DAYS)), previous: before.length === PERIOD_DAYS ? total(before) : null };
}

/**
 * Average position for the latest 28 days against the 28 before, the way Google works it out: weighted by how often
 * the site was shown each day. A day with no impressions is stored as position 0 and carries no weight, so it cannot
 * pull the average towards the top.
 */
export function positionFigure(position: MetricPoint[], impressions: MetricPoint[]): PeriodFigure | null {
  const shown = new Map(impressions.map((p) => [p.period_date, Number(p.value)]));
  const days = [...position].sort((a, b) => b.period_date.localeCompare(a.period_date));
  const average = (part: MetricPoint[]) => {
    let weight = 0, sum = 0;
    for (const p of part) { const w = shown.get(p.period_date) ?? 0; const v = Number(p.value); if (w > 0 && v > 0) { weight += w; sum += v * w; } }
    return weight ? sum / weight : null;
  };
  const current = average(days.slice(0, PERIOD_DAYS));
  if (current === null) return null;
  const before = days.slice(PERIOD_DAYS, PERIOD_DAYS * 2);
  return { current, previous: before.length === PERIOD_DAYS ? average(before) : null };
}

const FACTOR_TEXT = { findingsScore: "open issues", trendsScore: "recent figures moving the wrong way", freshnessScore: "data that is out of date" } as const;

export interface ScoreParts { issues: number; trends: number; current: number }

/** Stored JSON is untrusted input: read only the numbers we know, ignore everything else. */
export function pillarFactors(detail: unknown, pillar: Pillar): { heldBackBy: string | null; limited: boolean; parts: ScoreParts | null } {
  const row = Array.isArray(detail) ? detail.find((d) => d && typeof d === "object" && (d as { pillar?: unknown }).pillar === pillar) as Record<string, unknown> | undefined : undefined;
  if (!row) return { heldBackBy: null, limited: false, parts: null };
  const factors = (Object.keys(FACTOR_TEXT) as Array<keyof typeof FACTOR_TEXT>)
    .map((key) => ({ key, score: row[key] }))
    .filter((f): f is { key: keyof typeof FACTOR_TEXT; score: number } => typeof f.score === "number" && Number.isFinite(f.score))
    .sort((a, b) => a.score - b.score);
  const weakest = factors[0];
  const freshness = row.freshnessScore;
  const part = (key: keyof typeof FACTOR_TEXT) => factors.find((f) => f.key === key)?.score;
  const [issues, trends, current] = [part("findingsScore"), part("trendsScore"), part("freshnessScore")];
  return {
    heldBackBy: weakest && weakest.score < 80 ? FACTOR_TEXT[weakest.key] : null,
    limited: typeof freshness === "number" && freshness < 50,
    parts: issues !== undefined && trends !== undefined && current !== undefined ? { issues, trends, current } : null,
  };
}

// The caller passes the brand it already authorized via fetchPilotTenant. This function must
// NEVER choose a tenant itself: doing so once bypassed the access check (it picked the oldest
// brand regardless of who was signed in). auth-guard.test.ts fails if a data function does that again.
export async function fetchOverviewData(db: Kysely<Database>, brand: { id: string; name: string }): Promise<OverviewData> {
  const tenant = { id: brand.id, name: brand.name };

  return withTenant(db, tenant.id, async (trx) => {
    const series = (key: string, limit: number, hash?: string) => {
      let query = trx.selectFrom("metrics").select(["period_date", "value"]).where("tenant_id", "=", tenant.id).where("metric_key", "=", key);
      if (hash) query = query.where("dimensions_hash", "=", hash);
      return query.orderBy("period_date", "desc").limit(limit).execute();
    };
    const latest = async (key: string, hash?: string) => (await series(key, 1, hash))[0] ?? null;

    const [overall, seo, aeo, geo, impressions, clicks, position, speed] = await Promise.all([
      latest("health_score_overall"), latest("health_score_seo"), latest("health_score_aeo"), latest("health_score_geo"),
      series("gsc_impressions", 90), series("gsc_clicks", PERIOD_DAYS * 2), series("gsc_position", PERIOD_DAYS * 2),
      // psi-cwv records two series per metric; the phone one is the one that matters for search.
      latest("psi_performance_score", "mobile_lab"),
    ]);

    const factors = await trx.selectFrom("findings").select("detail")
      .where("tenant_id", "=", tenant.id).where("finding_type", "=", "health_score_factors").orderBy("last_seen_at", "desc").limit(1).executeTakeFirst();

    // One row per kind of issue, so fourteen copies of the same problem read as one line with a count.
    const issues = await trx.selectFrom("findings")
      .select(["finding_type", "task_id"])
      .select([sql<string>`count(*)`.as("n"), sql<boolean>`bool_or(severity in ('critical', 'error'))`.as("urgent")])
      .where("tenant_id", "=", tenant.id).where("resolved_at", "is", null).where("severity", "!=", "info").where("finding_type", "not in", NOT_ISSUES)
      .groupBy(["finding_type", "task_id"]).execute();

    const report = await trx.selectFrom("artifacts").select(["id", "period_start"])
      .where("tenant_id", "=", tenant.id).where("kind", "=", "monthly_report").where("status", "!=", "lint_failed")
      .orderBy("period_start", "desc").orderBy("generated_at", "desc").limit(1).executeTakeFirst();

    const num = (point: { value: string } | null) => (point && Number.isFinite(Number(point.value)) ? Number(point.value) : null);
    const impressionsFigure = periodFigure(impressions);
    const clicksFigure = periodFigure(clicks);
    const positionNow = positionFigure(position, impressions);
    const pillarScores = { SEO: num(seo), AEO: num(aeo), GEO: num(geo) };
    const topIssues = issues
      .map((row) => {
        const check = checkFor(row.task_id);
        const info = ISSUE_CATALOG[row.finding_type];
        return { type: row.finding_type, title: info?.title ?? humanizeKey(row.finding_type), why: info?.why ?? null, fix: info?.fix ?? null, count: Number(row.n), urgent: row.urgent === true, href: check.href, taskId: row.task_id };
      })
      .sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.count - a.count);
    const areas = topIssues.length
      ? await trx.selectFrom("tasks").select(["task_id", "pillar"]).where("task_id", "in", topIssues.map((i) => i.taskId)).execute()
      : [];

    return {
      tenant,
      health: {
        overall: num(overall),
        asOf: overall?.period_date ?? null,
        pillars: PILLARS.map((pillar) => ({ pillar, score: pillarScores[pillar], ...pillarFactors(factors?.detail, pillar) })),
      },
      search: impressionsFigure && clicksFigure && positionNow
        ? { impressions: impressionsFigure, clicks: clicksFigure, position: positionNow, through: impressions[0]!.period_date }
        : null,
      impressionsSeries: impressions,
      pageSpeed: num(speed),
      pageSpeedAsOf: speed?.period_date ?? null,
      openIssues: topIssues.reduce((sum, issue) => sum + issue.count, 0),
      topIssues: topIssues.slice(0, 5).map(({ taskId, ...issue }) => ({ ...issue, area: areas.find((a) => a.task_id === taskId)?.pillar ?? "" })),
      latestReport: report ? { id: report.id, periodStart: report.period_start } : null,
    };
  });
}

// firstCheck: when a line that has never been checked is next due (YYYY-MM-DD), so "not checked yet" comes with a date.
export interface CoverageItem { label: string; href: string | null; issues: number; urgent: boolean; drafts: number; checked: boolean; sample: boolean; firstCheck: string | null }
export interface OverviewExtras {
  // Everything scheduled for the brand, by area: one line per page of the app, with what is open on it.
  coverage: Array<{ pillar: Pillar; items: CoverageItem[] }>;
  // Phone page-speed readings, latest. LCP and INP in milliseconds, CLS unitless.
  vitals: { lcp: number | null; inp: number | null; cls: number | null };
  // Last 28 daily values, oldest first, for the small trend lines.
  clicksTrend: number[];
  positionTrend: number[];
  // Up to 90 dated values each, oldest first, for the charts that open their own section.
  charts: { position: TrendPoint[]; clickRate: TrendPoint[]; visits: TrendPoint[]; phoneSpeed: TrendPoint[]; health: TrendPoint[] };
}
export interface TrendPoint { date: string; value: number }

export async function fetchOverviewExtras(db: Kysely<Database>, tenantId: string): Promise<OverviewExtras> {
  return withTenant(db, tenantId, async (trx) => {
    const schedules = await trx.selectFrom("tenant_task_schedules as s").innerJoin("tasks as t", "t.task_id", "s.task_id")
      .select(["s.task_id", "s.last_run_at", "s.next_run_at", "t.pillar", "t.tier"]).where("s.tenant_id", "=", tenantId).execute();
    const issues = await trx.selectFrom("findings").select("task_id")
      .select([sql<string>`count(*)`.as("n"), sql<boolean>`bool_or(severity in ('critical', 'error'))`.as("urgent")])
      .where("tenant_id", "=", tenantId).where("resolved_at", "is", null).where("severity", "!=", "info").where("finding_type", "not in", NOT_ISSUES)
      .groupBy("task_id").execute();
    // A draft belongs to the check whose run produced it. A backlink list is a set of figures, not a draft.
    const drafts = await trx.selectFrom("artifacts as a").innerJoin("job_run_steps as s", "s.run_id", "a.run_id")
      .select("s.task_id").select(sql<string>`count(distinct a.id)`.as("n"))
      .where("a.tenant_id", "=", tenantId).where("a.status", "=", "pending_review").where("a.kind", "!=", "backlink_list").groupBy("s.task_id").execute();

    const latest = async (key: string) => {
      const row = await trx.selectFrom("metrics").select("value").where("tenant_id", "=", tenantId).where("metric_key", "=", key).where("dimensions_hash", "=", "mobile_lab").orderBy("period_date", "desc").limit(1).executeTakeFirst();
      return row && Number.isFinite(Number(row.value)) ? Number(row.value) : null;
    };
    const trend = async (key: string) => (await trx.selectFrom("metrics").select(["period_date", "value"]).where("tenant_id", "=", tenantId).where("metric_key", "=", key).orderBy("period_date", "desc").limit(PERIOD_DAYS).execute())
      .map((p) => Number(p.value)).filter(Number.isFinite).reverse();

    const history = async (key: string, hash?: string): Promise<TrendPoint[]> => {
      let query = trx.selectFrom("metrics").select(["period_date", "value"]).where("tenant_id", "=", tenantId).where("metric_key", "=", key);
      if (hash) query = query.where("dimensions_hash", "=", hash);
      return (await query.orderBy("period_date", "desc").limit(90).execute())
        .map((p) => ({ date: String(p.period_date).slice(0, 10), value: Number(p.value) })).filter((p) => Number.isFinite(p.value)).reverse();
    };

    const coverage = PILLARS.map((pillar) => {
      const byPage = new Map<string, CoverageItem>();
      for (const schedule of schedules.filter((s) => s.pillar === pillar)) {
        const check = checkFor(schedule.task_id);
        const key = check.href ?? check.label;
        const item = byPage.get(key) ?? { label: check.label, href: check.href, issues: 0, urgent: false, drafts: 0, checked: false, sample: false, firstCheck: null };
        const due = new Date(schedule.next_run_at).toISOString().slice(0, 10);
        if (!item.firstCheck || due < item.firstCheck) item.firstCheck = due;
        const open = issues.find((i) => i.task_id === schedule.task_id);
        item.issues += Number(open?.n ?? 0);
        item.urgent ||= open?.urgent === true;
        item.drafts += Number(drafts.find((d) => d.task_id === schedule.task_id)?.n ?? 0);
        item.checked ||= schedule.last_run_at !== null;
        item.sample ||= schedule.tier === "C" && !PAID_DATA_LIVE;
        byPage.set(key, item);
      }
      // What needs attention first, then alphabetical, so the order is stable from day to day.
      return { pillar, items: Array.from(byPage.values()).sort((a, b) => Number(b.issues > 0) - Number(a.issues > 0) || Number(b.drafts > 0) - Number(a.drafts > 0) || a.label.localeCompare(b.label)) };
    });

    return {
      coverage,
      vitals: { lcp: await latest("psi_lcp"), inp: await latest("psi_inp"), cls: await latest("psi_cls") },
      clicksTrend: await trend("gsc_clicks"),
      positionTrend: await trend("gsc_position"),
      charts: {
        // Position 0 means the site was not shown that day: there is no position to plot.
        position: (await history("gsc_position")).filter((p) => p.value > 0), clickRate: await history("gsc_ctr"), visits: await history("ga4_sessions"),
        phoneSpeed: await history("psi_performance_score", "mobile_lab"), health: await history("health_score_overall"),
      },
    };
  });
}
