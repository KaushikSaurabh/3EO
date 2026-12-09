import { sql, type Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import { calculatePrecedingPeriod, composeMonthlyReport } from "@3eo/tasks/src/monthly-report/index.js";
import { AUDIT_TASK_SLUGS, composeAuditReport } from "@3eo/tasks/src/audit-report/index.js";
import { NOT_ISSUES, PAID_DATA_LIVE, checkFor } from "./activity-data";
import { FIGURE_KINDS } from "./artifact-kinds";
import type { AuditReportView, MonthlyReportView } from "./report-view";
import type { TrendPoint } from "@/components/TrendCard";

// A report for any dates, worked out when it is asked for from the same figures and the same rules the
// monthly reports use. Nothing is stored: the saved monthly reports stay as the approved record.

export interface Period { start: string; end: string }
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The calendar month `back` months before the one `today` is in. */
export function calendarMonth(today: Date, back: number): Period {
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
  return { start: iso(start), end: iso(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0))) };
}

/** The period asked for, or last month when the dates are missing, reversed, in the future or longer than a year. */
export function reportPeriod(query: { from?: unknown; to?: unknown }, today: Date, fallback: Period = calendarMonth(today, 1)): Period {
  const { from, to } = query;
  if (isDay(from) && isDay(to) && from <= to && to <= iso(today) && Date.parse(to) - Date.parse(from) <= 366 * DAY) return { start: from, end: to };
  return fallback;
}

/** The `length` days ending on `end`, both included. */
export function daysEnding(end: string, length: number): Period {
  return { start: iso(new Date(Date.parse(`${end}T00:00:00Z`) - (length - 1) * DAY)), end };
}

interface FindingRow { resolved_at: Date | string | null; first_seen_at: Date | string }
/**
 * The issues as they stood at the end of the period: one fixed before the period began is left out,
 * and one fixed after it ended still counts as open.
 */
export function asOfPeriod<T extends FindingRow>(rows: T[], period: Period): T[] {
  const from = Date.parse(`${period.start}T00:00:00Z`), until = Date.parse(`${period.end}T00:00:00Z`) + DAY;
  return rows
    .filter((r) => new Date(r.first_seen_at).getTime() < until && (r.resolved_at === null || new Date(r.resolved_at).getTime() >= from))
    .map((r) => (r.resolved_at !== null && new Date(r.resolved_at).getTime() >= until ? { ...r, resolved_at: null } : r));
}

export interface FunctionRow { label: string; href: string | null; area: string; checks: number; newIssues: number; prepared: number }
export interface LiveReport {
  period: Period;
  monthly: MonthlyReportView;
  audit: AuditReportView;
  work: { checks: number; prepared: number; newIssues: number; resolved: number };
  /** Day-by-day readings inside the period, oldest first. */
  charts: { impressions: TrendPoint[]; clicks: TrendPoint[]; position: TrendPoint[]; clickRate: TrendPoint[]; visits: TrendPoint[]; phoneSpeed: TrendPoint[] };
  /** One row per function of the app that did anything in the period, busiest first. */
  functions: FunctionRow[];
}

export async function fetchLiveReport(db: Kysely<Database>, tenantId: string, period: Period): Promise<LiveReport> {
  const previous = calculatePrecedingPeriod(period.start, period.end);
  const from = new Date(`${period.start}T00:00:00Z`), until = new Date(Date.parse(`${period.end}T00:00:00Z`) + DAY);

  return withTenant(db, tenantId, async (trx) => {
    const metrics = (a: string, b: string) => trx.selectFrom("metrics").select(["metric_key", "value", "period_date", "dimensions", "dimensions_hash"])
      .where("tenant_id", "=", tenantId).where("period_date", ">=", a).where("period_date", "<=", b).execute();
    const [current, earlier] = await Promise.all([metrics(period.start, period.end), metrics(previous.start, previous.end)]);

    const auditRows = await trx.selectFrom("findings").selectAll()
      .where("tenant_id", "=", tenantId).where("task_id", "in", [...AUDIT_TASK_SLUGS]).where("first_seen_at", "<", until).execute();

    // One run is one check; its check is known through its step rows (same reading as the Activity page).
    const runs = await trx.selectFrom("runs as r")
      .leftJoin("job_run_steps as s", "s.run_id", "r.id").leftJoin("tasks as t", "t.task_id", "s.task_id")
      .select(["r.id", "r.status"]).select([sql<string | null>`min(s.task_id)`.as("task_id"), sql<string | null>`min(t.pillar)`.as("pillar")])
      .where("r.tenant_id", "=", tenantId).where("r.started_at", ">=", from).where("r.started_at", "<", until).groupBy("r.id").execute();
    const found = await trx.selectFrom("findings").select(["task_id"])
      .where("tenant_id", "=", tenantId).where("first_seen_at", ">=", from).where("first_seen_at", "<", until).where("finding_type", "not in", NOT_ISSUES).execute();
    const resolved = await trx.selectFrom("findings").select(sql<string>`count(*)`.as("n"))
      .where("tenant_id", "=", tenantId).where("resolved_at", ">=", from).where("resolved_at", "<", until).where("finding_type", "not in", NOT_ISSUES).executeTakeFirstOrThrow();
    const prepared = await trx.selectFrom("artifacts").select(["run_id", "kind", "status"])
      .where("tenant_id", "=", tenantId).where("generated_at", ">=", from).where("generated_at", "<", until).execute();

    const series = (key: string, hash?: string): TrendPoint[] => current
      .filter((m) => m.metric_key === key && (!hash || m.dimensions_hash === hash))
      .map((m) => ({ date: typeof m.period_date === "string" ? m.period_date.slice(0, 10) : iso(m.period_date as Date), value: Number(m.value) }))
      .filter((point) => Number.isFinite(point.value))
      .sort((x, y) => x.date.localeCompare(y.date));

    const rows = new Map<string, FunctionRow>();
    const rowFor = (taskId: string | null, pillar?: string | null) => {
      const check = checkFor(taskId);
      const row = rows.get(check.label) ?? { label: check.label, href: check.href, area: "", checks: 0, newIssues: 0, prepared: 0 };
      if (pillar && !row.area) row.area = pillar === "Cross" ? "All areas" : pillar;
      rows.set(check.label, row);
      return row;
    };
    const taskOfRun = new Map(runs.map((r) => [r.id, r.task_id]));
    const done = runs.filter((r) => r.status === "succeeded" && r.task_id);
    for (const run of done) rowFor(run.task_id, run.pillar).checks++;
    for (const f of found) rowFor(f.task_id).newIssues++;
    // What was prepared for the reader: not drafts that failed their check, and not lists of figures.
    const kept = prepared.filter((a) => a.status !== "lint_failed" && !FIGURE_KINDS.has(a.kind));
    for (const a of kept) rowFor(taskOfRun.get(a.run_id) ?? null).prepared++;

    return {
      period,
      monthly: composeMonthlyReport(current, earlier, period.start, period.end, { dataforseoLive: PAID_DATA_LIVE }),
      audit: composeAuditReport(asOfPeriod(auditRows, period), period.start, period.end),
      work: { checks: done.length, prepared: kept.length, newIssues: found.length, resolved: Number(resolved.n) },
      charts: {
        impressions: series("gsc_impressions"), clicks: series("gsc_clicks"),
        // Position 0 means the site was not shown that day: there is no position to plot.
        position: series("gsc_position").filter((point) => point.value > 0), clickRate: series("gsc_ctr"),
        visits: series("ga4_sessions"), phoneSpeed: series("psi_performance_score", "mobile_lab"),
      },
      functions: [...rows.values()].sort((a, b) => b.checks - a.checks || a.label.localeCompare(b.label)),
    };
  });
}

const cell = (v: string | number | null) => {
  const text = v === null ? "" : String(v);
  // A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
  const safe = typeof v === "string" && /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The whole report as one sheet: figures, then work by function, then issues. */
export function reportCsv(report: LiveReport): string {
  const lines: Array<Array<string | number | null>> = [
    ["Report", `${report.period.start} to ${report.period.end}`, "compared with", `${report.monthly.previousPeriod.start} to ${report.monthly.previousPeriod.end}`],
    [],
    ["Figures"],
    ["Area", "Measurement", "Split", "This period", "Previous period", "Change", "Change %", "Verdict", "Sample data"],
    ...report.monthly.sections.flatMap((s) => s.metrics.map((m) => [s.title, m.label, m.dimension, m.current, m.previous, m.delta, m.percentDelta, m.sample ? "not compared" : m.direction, m.sample ? "yes" : "no"])),
    [],
    ["Work by function"],
    ["Function", "Area", "Checks completed", "New issues found", "Drafts and reports prepared"],
    ...report.functions.map((f) => [f.label, f.area, f.checks, f.newIssues, f.prepared]),
    [],
    ["Issues"],
    ["Issue", "Page", "Priority", "Status", "First seen", "Last seen", "Found by", "What to do"],
    ...report.audit.issues.map((i) => [i.title, i.entityUrl, i.tier === "attention" ? "Needs attention" : i.tier === "worth" ? "Worth fixing" : "For your information", i.status, i.firstSeen, i.lastSeen, i.taskLabel, i.fix]),
  ];
  return lines.map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}
