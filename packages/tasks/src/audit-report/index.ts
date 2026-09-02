import type { StepContext, TaskModule } from "../types.js";

export const AUDIT_TASK_SLUGS = [
  "ai-crawler-audit",
  "gsc-technical-health",
  "schema-validation",
  "sitemap-review",
] as const;

export interface AuditReportInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export interface FindingItem {
  id: string;
  taskId: string;
  findingType: string;
  severity: string;
  entityUrl: string | null;
  detail: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
}

export interface FindingsBySeverity {
  critical: FindingItem[];
  high: FindingItem[];
  medium: FindingItem[];
  low: FindingItem[];
  info: FindingItem[];
  other: FindingItem[];
}

export interface AuditReportContent {
  period: {
    start: string;
    end: string;
  };
  summary: {
    totalFindingsCount: number;
    unresolvedFindingsCount: number;
    countsBySeverity: Record<string, number>;
    countsByTask: Record<string, number>;
  };
  findingsBySeverity: FindingsBySeverity;
  findingsGroupedByFirstSeen: Array<{
    firstSeenDate: string;
    count: number;
    findings: FindingItem[];
  }>;
}

/**
 * Pure function to group and summarize raw findings rows.
 */
export function composeAuditReport(
  findingsRows: Array<{
    id: string;
    task_id: string;
    finding_type: string;
    severity: string;
    entity_url: string | null;
    detail: Record<string, unknown>;
    first_seen_at: Date | string;
    last_seen_at: Date | string;
    resolved_at: Date | string | null;
  }>,
  periodStart: string,
  periodEnd: string
): AuditReportContent {
  const items: FindingItem[] = findingsRows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    findingType: r.finding_type,
    severity: r.severity.toLowerCase(),
    entityUrl: r.entity_url,
    detail: (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) ?? {},
    firstSeenAt: new Date(r.first_seen_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
  }));

  const bySeverity: FindingsBySeverity = {
    critical: [],
    high: [],
    medium: [],
    low: [],
    info: [],
    other: [],
  };

  const countsBySeverity: Record<string, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
    other: 0,
  };

  const countsByTask: Record<string, number> = {};

  let unresolvedCount = 0;

  for (const item of items) {
    countsByTask[item.taskId] = (countsByTask[item.taskId] ?? 0) + 1;

    if (!item.resolvedAt) {
      unresolvedCount++;
    }

    const sevKey = item.severity in bySeverity ? (item.severity as keyof FindingsBySeverity) : "other";
    bySeverity[sevKey].push(item);
    countsBySeverity[sevKey] = (countsBySeverity[sevKey] ?? 0) + 1;
  }

  const byFirstSeenMap = new Map<string, FindingItem[]>();
  for (const item of items) {
    const dateStr = item.firstSeenAt.slice(0, 10);
    const arr = byFirstSeenMap.get(dateStr) ?? [];
    arr.push(item);
    byFirstSeenMap.set(dateStr, arr);
  }

  const groupedByFirstSeen = Array.from(byFirstSeenMap.entries())
    .map(([dateStr, list]) => ({
      firstSeenDate: dateStr,
      count: list.length,
      findings: list,
    }))
    .sort((a, b) => b.firstSeenDate.localeCompare(a.firstSeenDate));

  return {
    period: { start: periodStart, end: periodEnd },
    summary: {
      totalFindingsCount: items.length,
      unresolvedFindingsCount: unresolvedCount,
      countsBySeverity,
      countsByTask,
    },
    findingsBySeverity: bySeverity,
    findingsGroupedByFirstSeen: groupedByFirstSeen,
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
