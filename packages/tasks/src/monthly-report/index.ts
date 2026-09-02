import type { StepContext, TaskModule } from "../types.js";

export interface MonthlyReportInput {
  runId: string;
  periodStart: string; // ISO date string "YYYY-MM-DD"
  periodEnd: string;   // ISO date string "YYYY-MM-DD"
}

export interface MetricSummary {
  metricKey: string;
  currentValue: number;
  previousValue: number;
  absoluteDelta: number;
  percentageDelta: number | null; // null if previousValue is 0
}

export interface MonthlyReportContent {
  period: {
    start: string;
    end: string;
  };
  previousPeriod: {
    start: string;
    end: string;
  };
  metrics: MetricSummary[];
  headline: {
    totalMetricsTracked: number;
    improvedMetricsCount: number;
    declinedMetricsCount: number;
  };
}

/**
 * Calculates preceding period date range given current periodStart and periodEnd.
 */
export function calculatePrecedingPeriod(periodStart: string, periodEnd: string): { start: string; end: string } {
  const startDate = new Date(periodStart);
  const endDate = new Date(periodEnd);
  const durationMs = endDate.getTime() - startDate.getTime() + 24 * 60 * 60 * 1000;

  const prevEndDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
  const prevStartDate = new Date(prevEndDate.getTime() - durationMs + 24 * 60 * 60 * 1000);

  return {
    start: prevStartDate.toISOString().slice(0, 10),
    end: prevEndDate.toISOString().slice(0, 10),
  };
}

/**
 * Pure function to aggregate raw metrics into trend summaries.
 */
export function composeMonthlyReport(
  currentRows: Array<{ metric_key: string; value: string | number }>,
  previousRows: Array<{ metric_key: string; value: string | number }>,
  periodStart: string,
  periodEnd: string
): MonthlyReportContent {
  const prevPeriod = calculatePrecedingPeriod(periodStart, periodEnd);

  const currentMap = new Map<string, number[]>();
  for (const row of currentRows) {
    const arr = currentMap.get(row.metric_key) ?? [];
    arr.push(Number(row.value));
    currentMap.set(row.metric_key, arr);
  }

  const previousMap = new Map<string, number[]>();
  for (const row of previousRows) {
    const arr = previousMap.get(row.metric_key) ?? [];
    arr.push(Number(row.value));
    previousMap.set(row.metric_key, arr);
  }

  const allKeys = Array.from(new Set([...currentMap.keys(), ...previousMap.keys()])).sort();

  const metricsSummaries: MetricSummary[] = allKeys.map((key) => {
    const currentVals = currentMap.get(key) ?? [];
    const previousVals = previousMap.get(key) ?? [];

    const isAverageMetric = key.includes("position") || key.includes("ctr") || key.includes("score");

    const currTotal = currentVals.reduce((acc, v) => acc + v, 0);
    const currVal = isAverageMetric
      ? (currentVals.length > 0 ? currTotal / currentVals.length : 0)
      : currTotal;

    const prevTotal = previousVals.reduce((acc, v) => acc + v, 0);
    const prevVal = isAverageMetric
      ? (previousVals.length > 0 ? prevTotal / previousVals.length : 0)
      : prevTotal;

    const absDelta = currVal - prevVal;
    let pctDelta: number | null = null;
    if (prevVal !== 0) {
      pctDelta = (absDelta / Math.abs(prevVal)) * 100;
    }

    return {
      metricKey: key,
      currentValue: Number(currVal.toFixed(4)),
      previousValue: Number(prevVal.toFixed(4)),
      absoluteDelta: Number(absDelta.toFixed(4)),
      percentageDelta: pctDelta !== null ? Number(pctDelta.toFixed(2)) : null,
    };
  });

  let improved = 0;
  let declined = 0;
  for (const m of metricsSummaries) {
    const isLowerBetter = m.metricKey.includes("position");
    if (isLowerBetter) {
      if (m.absoluteDelta < 0) improved++;
      else if (m.absoluteDelta > 0) declined++;
    } else {
      if (m.absoluteDelta > 0) improved++;
      else if (m.absoluteDelta < 0) declined++;
    }
  }

  return {
    period: { start: periodStart, end: periodEnd },
    previousPeriod: prevPeriod,
    metrics: metricsSummaries,
    headline: {
      totalMetricsTracked: metricsSummaries.length,
      improvedMetricsCount: improved,
      declinedMetricsCount: declined,
    },
  };
}

export const monthlyReportTask: TaskModule = {
  taskId: "monthly-report",
  steps: [
    {
      name: "compose_and_write",
      run: async (ctx: StepContext, input: MonthlyReportInput) => {
        const { runId, periodStart, periodEnd } = input;
        const prevPeriod = calculatePrecedingPeriod(periodStart, periodEnd);

        const currentMetrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", periodStart)
          .where("period_date", "<=", periodEnd)
          .select(["metric_key", "value", "period_date"])
          .execute();

        const previousMetrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", prevPeriod.start)
          .where("period_date", "<=", prevPeriod.end)
          .select(["metric_key", "value", "period_date"])
          .execute();

        const content = composeMonthlyReport(
          currentMetrics,
          previousMetrics,
          periodStart,
          periodEnd
        );

        const storageRef = JSON.stringify(content);

        const artifact = await ctx.db
          .insertInto("artifacts")
          .values({
            tenant_id: ctx.tenantId,
            run_id: runId,
            kind: "monthly_report",
            period_start: periodStart,
            period_end: periodEnd,
            storage_ref: storageRef,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        ctx.logger.info("monthly-report: written artifact", { artifactId: artifact.id });

        return { artifactId: artifact.id, content };
      },
    },
  ],
};
