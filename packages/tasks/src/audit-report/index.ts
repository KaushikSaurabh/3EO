import type { StepContext, TaskModule } from "../types.js";
import { ISSUE_CATALOG, TASK_LABELS, humanizeKey } from "./issue-catalog.js";

// Every task whose findings are audit problems about the SITE (not research output like keyword
// opportunities or AI-citation insights). ai-discovery-files-audit, image-alt-audit,
// internal-linking-audit and backlink-audit were missing before, so those problems never reached the report.
export const AUDIT_TASK_SLUGS = [
  "ai-crawler-audit",
  "gsc-technical-health",
  "schema-validation",
  "sitemap-review",
  "ai-discovery-files-audit",
  "image-alt-audit",
  "internal-linking-audit",
  "backlink-audit",
] as const;

export interface AuditReportInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export type Tier = "attention" | "worth" | "info";

export interface AuditIssue {
  taskId: string;
  taskLabel: string;
  findingType: string;
  title: string;
  why: string | null;
  fix: string | null;
  entityUrl: string | null;
  /** The raw severity the check recorded (error, warning, info...). */
  severity: string;
  /** What the reader should do with it: attention (fix soon), worth (worth fixing), info (for your information). */
  tier: Tier;
  status: "open" | "resolved";
  firstSeen: string; // YYYY-MM-DD
  lastSeen: string;  // YYYY-MM-DD
  /** True when first seen inside the reporting period. */
  newInPeriod: boolean;
  /** How many identical findings were recorded. Older runs recorded one per day; they are one issue here. */
  occurrences: number;
  /** The check's own message, when it gave one. */
  note: string | null;
}

export interface AuditReportContent {
  version: 2;
  period: { start: string; end: string };
  summary: {
    openIssues: number;
    resolvedIssues: number;
    newInPeriod: number;
    openByTier: Record<Tier, number>;
    openByTask: Array<{ taskId: string; label: string; open: number }>;
  };
  issues: AuditIssue[];
}

type Row = {
  id?: string;
  task_id: string;
  finding_type: string;
  severity: string;
  entity_url: string | null;
  detail: unknown;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  resolved_at: Date | string | null;
};

const SEVERITY_RANK: Record<string, number> = { critical: 5, high: 4, error: 4, medium: 3, warning: 3, low: 2, info: 1 };
const rankOf = (s: string) => SEVERITY_RANK[s] ?? 0;

/** The checks record critical/error/warning/info (some legacy rows high/medium/low). Anything unknown reads as information. */
export function tierOf(severity: string): Tier {
  const r = rankOf(severity.toLowerCase());
  return r >= 4 ? "attention" : r === 3 ? "worth" : "info";
}

const TIER_ORDER: Tier[] = ["attention", "worth", "info"];
const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

function noteOf(detail: unknown): string | null {
  const d = typeof detail === "string" ? safeParse(detail) : detail;
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  const text = typeof o.message === "string" ? o.message : typeof o.error === "string" ? o.error : null;
  return text ? text.slice(0, 300) : null;
}
function safeParse(s: string): unknown { try { return JSON.parse(s); } catch { return null; } }

/**
 * Pure function: raw finding rows -> a short, readable list of DISTINCT issues.
 * Rows are grouped by (check, type, page), so legacy duplicates (one row per day) collapse into one issue.
 */
export function composeAuditReport(rows: Row[], periodStart: string, periodEnd: string): AuditReportContent {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.task_id}\u0000${r.finding_type}\u0000${r.entity_url ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  const issues: AuditIssue[] = Array.from(groups.values()).map((g) => {
    const first = g[0]!;
    const info = ISSUE_CATALOG[first.finding_type];
    const worst = g.map((r) => r.severity.toLowerCase()).sort((a, b) => rankOf(b) - rankOf(a))[0]!;
    const firstSeen = g.map((r) => day(r.first_seen_at)).sort()[0]!;
    const lastSeen = g.map((r) => day(r.last_seen_at)).sort().at(-1)!;
    const latest = [...g].sort((a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime())[0]!;
    return {
      taskId: first.task_id,
      taskLabel: TASK_LABELS[first.task_id] ?? humanizeKey(first.task_id),
      findingType: first.finding_type,
      title: info?.title ?? humanizeKey(first.finding_type),
      why: info?.why ?? null,
      fix: info?.fix ?? null,
      entityUrl: first.entity_url,
      severity: worst,
      tier: tierOf(worst),
      status: g.every((r) => r.resolved_at) ? "resolved" : "open",
      firstSeen,
      lastSeen,
      newInPeriod: firstSeen >= periodStart && firstSeen <= periodEnd,
      occurrences: g.length,
      note: noteOf(latest.detail),
    };
  });

  issues.sort((a, b) =>
    (a.status === b.status ? 0 : a.status === "open" ? -1 : 1) ||
    TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) ||
    b.lastSeen.localeCompare(a.lastSeen) ||
    a.title.localeCompare(b.title));

  const open = issues.filter((i) => i.status === "open");
  const openByTier: Record<Tier, number> = { attention: 0, worth: 0, info: 0 };
  const openByTaskMap = new Map<string, { label: string; open: number }>();
  for (const i of open) {
    openByTier[i.tier]++;
    const t = openByTaskMap.get(i.taskId) ?? { label: i.taskLabel, open: 0 };
    t.open++;
    openByTaskMap.set(i.taskId, t);
  }

  return {
    version: 2,
    period: { start: periodStart, end: periodEnd },
    summary: {
      openIssues: open.length,
      resolvedIssues: issues.length - open.length,
      newInPeriod: issues.filter((i) => i.newInPeriod).length,
      openByTier,
      openByTask: Array.from(openByTaskMap, ([taskId, v]) => ({ taskId, label: v.label, open: v.open })).sort((a, b) => b.open - a.open || a.label.localeCompare(b.label)),
    },
    issues,
  };
}

export const auditReportTask: TaskModule = {
  taskId: "audit-report",
  steps: [
    {
      name: "compose_and_write",
      run: async (ctx: StepContext, input: AuditReportInput) => {
        const { runId, periodStart, periodEnd } = input;

        const periodEndDate = new Date(periodEnd);
        const periodEndBoundary = new Date(periodEndDate.getTime() + 24 * 60 * 60 * 1000 - 1);

        const rows = await ctx.db
          .selectFrom("findings")
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "in", [...AUDIT_TASK_SLUGS])
          .where("first_seen_at", "<=", periodEndBoundary)
          .selectAll()
          .execute();

        const content = composeAuditReport(rows, periodStart, periodEnd);
        const storageRef = JSON.stringify(content);

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: runId,
            kind: "audit_report",
            period_start: periodStart,
            period_end: periodEnd,
            storage_ref: storageRef,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        ctx.logger.info("audit-report: written artifact", { artifactId: artifact.id });

        return { artifactId: artifact.id, content };
      },
    },
  ],
};
