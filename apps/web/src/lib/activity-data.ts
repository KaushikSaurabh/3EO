import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { NAV_GROUPS } from "./workspace-nav";

// Activity is a client page: it says what was done for the brand and what is next. It must never show how
// the work is produced, so this file does not read step names, error text, providers or costs at all.
// (activity.ui-test.tsx fails if any of those column names appear here.)

// Paid checks read sample data until the paid data source is switched to live. Flip this then.
export const PAID_DATA_LIVE = false;

const WINDOW_DAYS = 30;
const PAGE_SIZE = 20;
// The scheduled tick is capped at 30 minutes, so a check still "running" after that has stopped.
const STUCK_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const BLOCKED_FINDING = "tier_c_spend_blocked";
const REPORT_KINDS = new Set(["monthly_report", "audit_report"]);
const FIGURE_KINDS = new Set(["backlink_list"]);
// Stored as findings but not issues: the pause record and the monthly score's own breakdown.
export const NOT_ISSUES = [BLOCKED_FINDING, "health_score_factors"];
// A check whose result is a new figure worth a row of its own even though it finds no issues. Empty now
// that the health score is worked out daily: a daily figure is routine and belongs in the footer count.
const FIGURE_CHECKS = new Set<string>();

// Which page shows each check's work. The name is the label that page already has in the sidebar
// (workspace-nav.ts), so a check is called the same thing everywhere; `label` is only for pages that
// have no sidebar sub-item of their own.
const CHECKS = new Map<string, { href: string; label?: string }>([
  ["gsc-technical-health", { href: "/technical/gsc-health" }],
  ["sitemap-review", { href: "/technical/sitemap" }],
  ["psi-cwv", { href: "/technical/core-web-vitals" }],
  ["page-speed-recommendations", { href: "/technical/core-web-vitals" }],
  ["gsc-health", { href: "/search-analytics" }],
  ["gsc-query-opportunities", { href: "/opportunities", label: "Search opportunities" }],
  ["keyword-research", { href: "/search/keyword-research" }],
  ["rank-tracking", { href: "/search/rank-tracking" }],
  ["competitor-serp-benchmark", { href: "/search/competitor-benchmark" }],
  ["ga4-analysis", { href: "/ga4-analytics" }],
  ["on-page-content-health", { href: "/content/on-page-health" }],
  ["internal-linking-audit", { href: "/content/internal-links" }],
  ["internal-linking-remediation", { href: "/content/internal-links" }],
  ["backlink-audit", { href: "/backlinks", label: "Backlinks" }],
  ["backlink-list", { href: "/backlinks", label: "Backlinks" }],
  ["ai-crawler-audit", { href: "/answers/crawler-access" }],
  ["schema-validation", { href: "/answers/schema-validation" }],
  ["ai-discovery-files-audit", { href: "/answers/discovery-files" }],
  ["image-alt-audit", { href: "/answers/image-alt-text" }],
  ["ai-citation-setup-suggestion", { href: "/answers/citation-setup" }],
  ["schema-generation", { href: "/answers/schema-generation" }],
  ["alt-text-generation", { href: "/answers/alt-text-generation" }],
  ["direct-answer-optimization", { href: "/answers/direct-answer-optimization" }],
  ["ai-citation-tracking", { href: "/ai/citation-tracking" }],
  ["competitor-battlecards", { href: "/ai/battlecards" }],
  ["article-writer", { href: "/studio/articles", label: "Articles" }],
  ["blog-post-draft", { href: "/studio/articles", label: "Articles" }],
  ["monthly-report", { href: "/reports", label: "Monthly report" }],
  ["audit-report", { href: "/reports", label: "Audit report" }],
  ["health-score", { href: "/composite-health", label: "Composite health" }],
  ["trusted-source-discovery", { href: "/settings/brand", label: "Suggested source sites" }],
]);

const UNKNOWN_CHECK = "Scheduled check";
const navLabel = (href: string) => NAV_GROUPS.flatMap((group) => group.subItems ?? []).find((item) => item.href === href)?.label;

/** The client-facing name and page for a check. An id with no entry gets a neutral name, never the raw id. */
export function checkFor(taskId: string | null): { label: string; href: string | null } {
  const check = taskId ? CHECKS.get(taskId) : undefined;
  if (!check) return { label: UNKNOWN_CHECK, href: null };
  return { label: check.label ?? navLabel(check.href) ?? UNKNOWN_CHECK, href: check.href };
}

export const AREAS = ["SEO", "AEO", "GEO"] as const;
export type Area = (typeof AREAS)[number];
const areaName = (pillar: string | null) => (pillar === "SEO" || pillar === "AEO" || pillar === "GEO" ? pillar : pillar ? "All areas" : "");

export interface ActivityRaw {
  timezone: string;
  suspended: boolean;
  paidAllowance: number;
  paidRunsThisMonth: number;
  hasAnyRun: boolean;
  openIssues: number;
  resolvedIssues: number; // in the window
  pendingDrafts: number; // waiting for review now
  pendingReports: number;
  approved: number; // in the window
  runs: Array<{ id: string; status: string; startedAt: Date; finishedAt: Date | null; taskId: string | null; pillar: string | null; tier: string | null }>;
  newFindings: Array<{ taskId: string; firstSeenAt: Date }>;
  artifacts: Array<{ id: string; runId: string; kind: string; status: string; generatedAt: Date }>;
  paused: Array<{ taskId: string; pillar: string | null; reason: string | null; used: number | null; limit: number | null; lastSeenAt: Date }>;
  schedules: Array<{ taskId: string; pillar: string | null; cadence: string; nextRunAt: Date; lastRunAt: Date | null }>;
}

/** Read-only. Everything the page needs for one brand: the last 30 days of checks, plus the 30 before for comparison. */
export async function fetchActivityRaw(db: Kysely<Database>, tenantId: string, now: Date): Promise<ActivityRaw | null> {
  const tenant = await db
    .selectFrom("tenants")
    .select(["reporting_timezone", "suspend_at", "tier_c_monthly_task_runs"])
    .where("id", "=", tenantId)
    .executeTakeFirst();
  if (!tenant) return null;
  const windowStart = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  // Twice the window is read so each headline number can be set against the 30 days before it.
  const since = new Date(now.getTime() - 2 * WINDOW_DAYS * DAY_MS);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  return withTenant(db, tenantId, async (trx) => {
    // One run is one check. Its check is known only through its step rows; a run that resumed
    // entirely from earlier work, or failed before its first step, has none.
    const runs = await trx
      .selectFrom("runs as r")
      .leftJoin("job_run_steps as s", "s.run_id", "r.id")
      .leftJoin("tasks as t", "t.task_id", "s.task_id")
      .select(["r.id", "r.status", "r.started_at", "r.finished_at"])
      .select([sql<string | null>`min(s.task_id)`.as("task_id"), sql<string | null>`min(t.pillar)`.as("pillar"), sql<string | null>`min(t.tier)`.as("tier")])
      .where("r.tenant_id", "=", tenantId)
      .where("r.started_at", ">=", since)
      .groupBy("r.id")
      .orderBy("r.started_at", "desc")
      .execute();

    const anyRun = runs.length > 0
      || (await sql<{ found: boolean }>`select exists(select 1 from runs where tenant_id = ${tenantId}) as found`.execute(trx)).rows[0]?.found === true;

    // findings.run_id is overwritten each time an issue is seen again, so it cannot say which check
    // first found it. first_seen_at can: it is set once, during the check that found it.
    const newFindings = await trx
      .selectFrom("findings")
      .select(["task_id", "first_seen_at"])
      .where("tenant_id", "=", tenantId)
      .where("first_seen_at", ">=", since)
      .where("finding_type", "not in", NOT_ISSUES)
      .execute();

    const artifacts = await trx
      .selectFrom("artifacts")
      .select(["id", "run_id", "kind", "status", "generated_at"])
      .where("tenant_id", "=", tenantId)
      .where("generated_at", ">=", since)
      .execute();

    // A paid check that did not start leaves no steps; the open finding is the only record of which check it was.
    const paused = await trx
      .selectFrom("findings as f")
      .leftJoin("tasks as t", "t.task_id", "f.task_id")
      .select(["f.task_id", "f.detail", "f.last_seen_at", "t.pillar"])
      .where("f.tenant_id", "=", tenantId)
      .where("f.finding_type", "=", BLOCKED_FINDING)
      .where("f.resolved_at", "is", null)
      .execute();

    const schedules = await trx
      .selectFrom("tenant_task_schedules as s")
      .leftJoin("tasks as t", "t.task_id", "s.task_id")
      .select(["s.task_id", "s.cadence", "s.next_run_at", "s.last_run_at", "t.pillar"])
      .where("s.tenant_id", "=", tenantId)
      .execute();

    const openIssues = await trx.selectFrom("findings").select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("resolved_at", "is", null).where("severity", "!=", "info").where("finding_type", "not in", NOT_ISSUES).executeTakeFirstOrThrow();
    const resolvedIssues = await trx.selectFrom("findings").select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("resolved_at", ">=", windowStart).where("finding_type", "not in", NOT_ISSUES).executeTakeFirstOrThrow();
    const pending = await trx.selectFrom("artifacts").select(["kind"]).select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("status", "=", "pending_review").groupBy("kind").execute();
    const approved = await trx.selectFrom("artifacts").select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("approved_at", ">=", windowStart).executeTakeFirstOrThrow();
    const pendingOf = (reports: boolean) => pending.filter((row) => REPORT_KINDS.has(row.kind) === reports && !FIGURE_KINDS.has(row.kind)).reduce((sum, row) => sum + Number(row.n), 0);

    // Same count the runner's allowance gate uses.
    const paidRuns = await trx
      .selectFrom("job_run_steps")
      .innerJoin("tasks", "tasks.task_id", "job_run_steps.task_id")
      .select(sql<string>`count(distinct job_run_steps.run_id)`.as("n"))
      .where("job_run_steps.tenant_id", "=", tenantId)
      .where("tasks.tier", "=", "C")
      .where("job_run_steps.created_at", ">=", monthStart)
      .executeTakeFirstOrThrow();

    const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
    return {
      timezone: tenant.reporting_timezone,
      suspended: !!tenant.suspend_at && tenant.suspend_at <= now,
      paidAllowance: tenant.tier_c_monthly_task_runs,
      paidRunsThisMonth: Number(paidRuns.n),
      hasAnyRun: anyRun,
      openIssues: Number(openIssues.n),
      resolvedIssues: Number(resolvedIssues.n),
      pendingDrafts: pendingOf(false),
      pendingReports: pendingOf(true),
      approved: Number(approved.n),
      runs: runs.map((r) => ({ id: r.id, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at, taskId: r.task_id, pillar: r.pillar, tier: r.tier })),
      newFindings: newFindings.map((f) => ({ taskId: f.task_id, firstSeenAt: f.first_seen_at })),
      artifacts: artifacts.map((a) => ({ id: a.id, runId: a.run_id, kind: a.kind, status: a.status, generatedAt: a.generated_at })),
      paused: paused.map((p) => ({
        taskId: p.task_id, pillar: p.pillar, lastSeenAt: p.last_seen_at,
        reason: typeof p.detail?.reason === "string" ? p.detail.reason : null, used: num(p.detail?.used), limit: num(p.detail?.limit),
      })),
      schedules: schedules.map((s) => ({ taskId: s.task_id, pillar: s.pillar, cadence: s.cadence, nextRunAt: s.next_run_at, lastRunAt: s.last_run_at })),
    };
  });
}

export type Tone = "good" | "warn" | "bad" | "info";
export interface ActivityRow { key: string; date: string; check: string; area: string; result: string; tone: Tone; href: string | null; linkLabel: string | null; sample: boolean }
export interface ActivityProblem { key: string; check: string; area: string; when: string; meaning: string }
export interface ActivityUpcoming { key: string; check: string; area: string; howOften: string; next: string }
export interface ActivityDay { key: string; label: string; completed: number; failed: number }
export interface ActivityView {
  // Everything in `totals`, `days` and `byArea` covers the last 30 days, whatever the area filter says.
  totals: { completed: number; failed: number; newIssues: number; resolvedIssues: number; prepared: number; approved: number };
  // The same three counts for the 30 days before, for "vs previous 30 days".
  previous: { completed: number; newIssues: number; prepared: number };
  days: ActivityDay[];
  byArea: Array<{ area: string; completed: number }>;
  waiting: { drafts: number; reports: number; openIssues: number };
  // `notable` names the weekly and monthly checks that fall on that day; daily ones are only counted.
  week: Array<{ weekday: string; label: string; count: number; notable: string[] }>;
  cadences: Array<{ howOften: string; count: number }>;
  timezone: string;
  suspended: boolean;
  hasAnyRun: boolean;
  summary: { completed: number; failed: number; nextCheck: string | null };
  problems: ActivityProblem[];
  rows: ActivityRow[];
  totalRows: number;
  page: number;
  pages: number;
  routineCount: number;
  upcoming: ActivityUpcoming[];
  paid: { used: number; allowance: number; sample: boolean } | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Pure: turns the stored rows into the wording the page shows. `manager` = owner or admin. */
export function buildActivity(raw: ActivityRaw, opts: { now: Date; area?: Area; page?: number; manager: boolean }): ActivityView {
  const { now } = opts;
  let timezone = raw.timezone || "UTC";
  try { new Intl.DateTimeFormat("en-GB", { timeZone: timezone }); } catch { timezone = "UTC"; }
  const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: timezone });
  const inArea = (pillar: string | null) => !opts.area || pillar === opts.area;

  // An overdue check runs at the next tick, so its date is never shown as one already past.
  const nextAt = (date: Date) => (date < now ? now : date);
  const scheduleFor = new Map(raw.schedules.map((s) => [s.taskId, s]));
  const artifactsByRun = new Map<string, ActivityRaw["artifacts"]>();
  for (const artifact of raw.artifacts) artifactsByRun.set(artifact.runId, [...(artifactsByRun.get(artifact.runId) ?? []), artifact]);

  const dayKey = (date: Date) => date.toLocaleDateString("en-CA", { timeZone: timezone });
  const days = new Map<string, ActivityDay>();
  for (let back = WINDOW_DAYS - 1; back >= 0; back--) {
    const date = new Date(now.getTime() - back * DAY_MS);
    days.set(dayKey(date), { key: dayKey(date), label: day(date), completed: 0, failed: 0 });
  }
  const areaCounts = new Map<string, number>();
  let totalCompleted = 0;
  let totalFailed = 0;
  let previousCompleted = 0;
  const windowStart = new Date(now.getTime() - WINDOW_DAYS * DAY_MS);
  const isPrepared = (a: ActivityRaw["artifacts"][number]) => a.status !== "lint_failed" && !FIGURE_KINDS.has(a.kind);

  const rows: ActivityRow[] = [];
  const problems: ActivityProblem[] = [];
  let routineCount = 0;
  let completed = 0;
  let failed = 0;
  const weekAgo = now.getTime() - 7 * DAY_MS;

  for (const run of raw.runs) {
    if (run.startedAt < windowStart) {
      if (run.status === "succeeded" && run.taskId) previousCompleted++;
      continue;
    }
    const check = checkFor(run.taskId);
    const area = areaName(run.pillar);
    const recent = run.startedAt.getTime() >= weekAgo;
    const stuck = run.status === "running" && now.getTime() - run.startedAt.getTime() > STUCK_MS;
    const sample = run.tier === "C" && !PAID_DATA_LIVE;
    const base = { key: run.id, date: day(run.startedAt), check: check.label, area, sample };

    if (run.status === "failed" || stuck) {
      if (recent) failed++;
      totalFailed++;
      const failedDay = days.get(dayKey(run.startedAt));
      if (failedDay) failedDay.failed++;
      if (inArea(run.pillar)) rows.push({ ...base, result: "Could not complete", tone: "bad", href: null, linkLabel: null });
      // Listed as a problem until the same check has completed again. A failure with no known check
      // cannot be matched to a later success, so it is listed for a week.
      const schedule = run.taskId ? scheduleFor.get(run.taskId) : undefined;
      const recovered = run.taskId ? !!schedule?.lastRunAt && schedule.lastRunAt > run.startedAt : !recent;
      if (!recovered) {
        const next = schedule && !raw.suspended ? ` The next check is on ${day(nextAt(schedule.nextRunAt))}.` : "";
        problems.push({
          key: run.id, check: check.label, area, when: day(run.startedAt),
          meaning: run.taskId ? `${check.label} was not updated on ${day(run.startedAt)}.${next}` : `A scheduled check did not complete on ${day(run.startedAt)}.`,
        });
      }
      continue;
    }
    if (run.status === "running") {
      if (inArea(run.pillar)) rows.push({ ...base, result: "In progress", tone: "info", href: null, linkLabel: null });
      continue;
    }
    if (run.status !== "succeeded" || !run.taskId) continue; // nothing was done in this run
    if (recent) completed++;
    totalCompleted++;
    const doneDay = days.get(dayKey(run.startedAt));
    if (doneDay) doneDay.completed++;
    areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);
    if (!inArea(run.pillar)) continue;

    const produced = artifactsByRun.get(run.id) ?? [];
    const end = (run.finishedAt ?? now).getTime();
    const found = raw.newFindings.filter((f) => f.taskId === run.taskId && f.firstSeenAt >= run.startedAt && f.firstSeenAt.getTime() <= end).length;
    const one = produced.length === 1 ? produced[0]! : null;
    const link = one ? `/studio/${one.id}` : "/studio";

    if (produced.length && produced.every((a) => REPORT_KINDS.has(a.kind))) {
      rows.push({ ...base, tone: "good", result: one ? "Report ready" : `${produced.length} reports ready`, href: one ? link : "/reports", linkLabel: one ? "Open report" : "Open reports" });
    } else if (produced.length && produced.every((a) => FIGURE_KINDS.has(a.kind))) {
      rows.push({ ...base, tone: "info", result: "Figures updated", href: check.href, linkLabel: "View figures" });
    } else if (produced.length && produced.every((a) => a.status === "lint_failed")) {
      rows.push({ ...base, tone: "warn", result: one ? "Draft needs revision" : `${produced.length} drafts need revision`, href: link, linkLabel: one ? "Open draft" : "Open drafts" });
    } else if (produced.length) {
      rows.push({ ...base, tone: "good", result: one ? "Draft ready for review" : `${produced.length} drafts ready for review`, href: link, linkLabel: one ? "Open draft" : "Open drafts" });
    } else if (found > 0) {
      rows.push({ ...base, tone: "warn", result: `${plural(found, "new issue")} found`, href: check.href, linkLabel: check.href ? "View issues" : null });
    } else if (FIGURE_CHECKS.has(run.taskId)) {
      rows.push({ ...base, tone: "info", result: "Figures updated", href: check.href, linkLabel: "View figures" });
    } else {
      routineCount++;
    }
  }

  for (const block of raw.paused) {
    const check = checkFor(block.taskId);
    const quota = block.reason === "quota_reached";
    const counts = block.used !== null && block.limit !== null ? ` (${block.used} of ${block.limit} paid checks used)` : "";
    // The allowance is owner and admin information; everyone else only learns that the check is paused.
    const meaning = opts.manager
      ? quota ? `Paused: monthly allowance reached${counts}. Resumes next month.` : "Paused: paid checks are switched off for this brand."
      : quota ? "Paused until next month." : "Paused.";
    problems.push({ key: `paused-${block.taskId}`, check: check.label, area: areaName(block.pillar), when: day(block.lastSeenAt), meaning });
  }

  // Background work that runs every tick is left out; it appears in Recent work when it produces something.
  const upcomingSchedules = raw.suspended ? [] : raw.schedules.filter((s) => s.cadence !== "hourly").sort((a, b) => nextAt(a.nextRunAt).getTime() - nextAt(b.nextRunAt).getTime());
  const upcoming = upcomingSchedules.map((s) => ({
    key: s.taskId, check: checkFor(s.taskId).label, area: areaName(s.pillar),
    howOften: s.cadence.charAt(0).toUpperCase() + s.cadence.slice(1), next: day(nextAt(s.nextRunAt)),
  }));

  // The next seven days: a daily check counts on every day from its next date, the others on their date only.
  const week = Array.from({ length: 7 }, (_, ahead) => {
    const date = new Date(now.getTime() + ahead * DAY_MS);
    const key = dayKey(date);
    const due = upcomingSchedules.filter((s) => { const next = dayKey(nextAt(s.nextRunAt)); return s.cadence === "daily" ? next <= key : next === key; });
    const count = due.length;
    const notable = Array.from(new Set(due.filter((s) => s.cadence !== "daily").map((s) => checkFor(s.taskId).label)));
    return { notable, weekday: date.toLocaleDateString("en-GB", { weekday: "short", timeZone: timezone }), label: date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: timezone }), count };
  });
  const cadences = ["daily", "weekly", "monthly"].map((cadence) => ({ howOften: cadence.charAt(0).toUpperCase() + cadence.slice(1), count: upcomingSchedules.filter((s) => s.cadence === cadence).length })).filter((c) => c.count > 0);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, opts.page ?? 1), pages);
  return {
    totals: {
      completed: totalCompleted, failed: totalFailed, newIssues: raw.newFindings.filter((f) => f.firstSeenAt >= windowStart).length, resolvedIssues: raw.resolvedIssues,
      prepared: raw.artifacts.filter((a) => isPrepared(a) && a.generatedAt >= windowStart).length, approved: raw.approved,
    },
    previous: {
      completed: previousCompleted, newIssues: raw.newFindings.filter((f) => f.firstSeenAt < windowStart).length,
      prepared: raw.artifacts.filter((a) => isPrepared(a) && a.generatedAt < windowStart).length,
    },
    days: Array.from(days.values()),
    byArea: ["SEO", "AEO", "GEO", "All areas"].map((name) => ({ area: name, completed: areaCounts.get(name) ?? 0 })).filter((a) => a.completed > 0),
    waiting: { drafts: raw.pendingDrafts, reports: raw.pendingReports, openIssues: raw.openIssues },
    week,
    cadences,
    timezone,
    suspended: raw.suspended,
    hasAnyRun: raw.hasAnyRun,
    summary: { completed, failed, nextCheck: upcoming[0]?.next ?? null },
    problems,
    rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    totalRows: rows.length,
    page,
    pages,
    routineCount,
    upcoming,
    paid: opts.manager ? { used: raw.paidRunsThisMonth, allowance: raw.paidAllowance, sample: !PAID_DATA_LIVE } : null,
  };
}
