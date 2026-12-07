import type { StepContext, TaskModule } from "../types.js";
import { calculatePrecedingPeriod, composeMonthlyReport } from "../monthly-report/index.js";

// Design/Reasoning for weights:
// The overall health score is composed of 3 factors:
// 1. Open Findings (50% weight): Reflects the current volume and severity of unresolved issues.
// 2. Metric Trends (30% weight): Reflects the recent trajectory (improving/declining metrics).
// 3. Freshness (20% weight): Reflects data quality; stale data penalizes the score so that
//    a tenant with broken integrations doesn't appear perfectly healthy due to lack of new findings.
export const WEIGHT_FINDINGS = 0.50;
export const WEIGHT_TRENDS = 0.30;
export const WEIGHT_FRESHNESS = 0.20;

// Severity deductions: how much each open finding deducts from the findings component score (max 100).
// Critical/high deduct more, minor issues deduct less.
export const DEDUCTION_CRITICAL = 20;
export const DEDUCTION_HIGH = 10;
export const DEDUCTION_ERROR = 5;
export const DEDUCTION_WARNING = 2;
export const DEDUCTION_INFO = 0.5;

// Freshness decay: score drops off the older the last successful run is.
export const FRESHNESS_MAX_DAYS = 30; // After 30 days, freshness score is 0.

export interface HealthScoreInput {
  runId: string;
  periodStart: string;
  periodEnd: string;
}

export function calculateFindingsScore(findingsRows: Array<{ severity: string }>): number {
  let deduction = 0;
  for (const row of findingsRows) {
    const sev = row.severity.toLowerCase();
    if (sev === "critical") deduction += DEDUCTION_CRITICAL;
    else if (sev === "high") deduction += DEDUCTION_HIGH;
    else if (sev === "error") deduction += DEDUCTION_ERROR;
    else if (sev === "warning") deduction += DEDUCTION_WARNING;
    else if (sev === "info") deduction += DEDUCTION_INFO;
    else deduction += DEDUCTION_WARNING; // Default fallback
  }
  return Math.max(0, 100 - deduction);
}

export function calculateTrendsScore(improved: number, declined: number): number {
  const total = improved + declined;
  if (total === 0) return 100; // No trends data = neutral/perfect (can't penalize for no metrics yet)

  // Score is % of improving metrics
  return (improved / total) * 100;
}

export function calculateFreshnessScore(taskRuns: Array<{ last_success_at: Date | null }>): number {
  if (taskRuns.length === 0) return 0;

  const now = Date.now();
  let totalScore = 0;

  for (const run of taskRuns) {
    if (!run.last_success_at) {
      // Never succeeded
      continue;
    }
    const daysOld = (now - run.last_success_at.getTime()) / (1000 * 60 * 60 * 24);
    if (daysOld <= 0) {
      totalScore += 100;
    } else if (daysOld >= FRESHNESS_MAX_DAYS) {
      totalScore += 0;
    } else {
      totalScore += 100 * (1 - (daysOld / FRESHNESS_MAX_DAYS));
    }
  }

  return totalScore / taskRuns.length;
}

export interface FactorItem {
  pillar: string;
  findingsScore: number;
  trendsScore: number;
  freshnessScore: number;
  overallScore: number;
}

export const healthScoreTask: TaskModule = {
  taskId: "health-score",
  steps: [
    {
      name: "compute",
      run: async (ctx: StepContext, input: HealthScoreInput) => {
        const { periodStart, periodEnd } = input;

        // 1. Get all tasks and their pillars
        const allTasks = await ctx.db
          .selectFrom("tasks")
          .select(["task_id", "pillar"])
          .execute();

        const tasksByPillar: Record<string, string[]> = {
          SEO: [], AEO: [], GEO: [], Cross: []
        };
        for (const t of allTasks) {
          if (tasksByPillar[t.pillar]) {
            tasksByPillar[t.pillar]!.push(t.task_id);
          }
        }

        // 2. Get Open Findings
        const openFindings = await ctx.db
          .selectFrom("findings")
          .select(["task_id", "severity"])
          .where("tenant_id", "=", ctx.tenantId)
          .where("resolved_at", "is", null)
          .execute();

        // 3. Get Metrics Trends
        const prevPeriod = calculatePrecedingPeriod(periodStart, periodEnd);
        const currentMetrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", periodStart)
          .where("period_date", "<=", periodEnd)
          .select(["metric_key", "value", "period_date", "dimensions", "task_id"])
          .execute();

        const previousMetrics = await ctx.db
          .selectFrom("metrics")
          .where("tenant_id", "=", ctx.tenantId)
          .where("period_date", ">=", prevPeriod.start)
          .where("period_date", "<=", prevPeriod.end)
          .select(["metric_key", "value", "period_date", "dimensions", "task_id"])
          .execute();

        // 4. Get Freshness (latest successful step per task)
        // We use an aggregate query to find the max updated_at for succeeded steps per task
        const latestSteps = await ctx.db
          .selectFrom("job_run_steps")
          .select([
             "task_id",
             (eb) => eb.fn.max("updated_at").as("last_success_at")
          ])
          .where("tenant_id", "=", ctx.tenantId)
          .where("status", "=", "succeeded")
          .groupBy("task_id")
          .execute();

        const factors: FactorItem[] = [];
        const scoresToStore: Array<{ metricKey: string, score: number }> = [];

        let totalFindingsScore = 0;
        let totalTrendsScore = 0;
        let totalFreshnessScore = 0;
        let validPillarsCount = 0;

        for (const pillar of ["SEO", "AEO", "GEO"]) {
          const pillarTasks = tasksByPillar[pillar] || [];
          if (pillarTasks.length === 0) continue;

          // Findings for this pillar
          const pillarFindings = openFindings.filter(f => pillarTasks.includes(f.task_id));
          const findingsScore = calculateFindingsScore(pillarFindings);

          // Trends for this pillar
          const pillarCurrentMetrics = currentMetrics.filter(m => pillarTasks.includes(m.task_id));
          const pillarPreviousMetrics = previousMetrics.filter(m => pillarTasks.includes(m.task_id));

          const trendReport = composeMonthlyReport(pillarCurrentMetrics, pillarPreviousMetrics, periodStart, periodEnd);
          const trendsScore = calculateTrendsScore(trendReport.headline.improvedMetricsCount, trendReport.headline.declinedMetricsCount);

          // Freshness for this pillar
          const pillarFreshness = pillarTasks.map(tId => {
            const row = latestSteps.find(s => s.task_id === tId);
            return {
              last_success_at: row && row.last_success_at ? new Date(row.last_success_at as any) : null
            };
          });
          const freshnessScore = calculateFreshnessScore(pillarFreshness);

          const pillarScore = (findingsScore * WEIGHT_FINDINGS) + (trendsScore * WEIGHT_TRENDS) + (freshnessScore * WEIGHT_FRESHNESS);
          const roundedScore = Math.round(pillarScore);

          scoresToStore.push({
            metricKey: `health_score_${pillar.toLowerCase()}`,
            score: roundedScore
          });

          factors.push({
            pillar,
            findingsScore,
            trendsScore,
            freshnessScore,
            overallScore: roundedScore
          });

          totalFindingsScore += findingsScore;
          totalTrendsScore += trendsScore;
          totalFreshnessScore += freshnessScore;
          validPillarsCount++;
        }

        if (validPillarsCount > 0) {
          const avgFindings = totalFindingsScore / validPillarsCount;
          const avgTrends = totalTrendsScore / validPillarsCount;
          const avgFreshness = totalFreshnessScore / validPillarsCount;

          const overallScore = (avgFindings * WEIGHT_FINDINGS) + (avgTrends * WEIGHT_TRENDS) + (avgFreshness * WEIGHT_FRESHNESS);

          scoresToStore.push({
            metricKey: "health_score_overall",
            score: Math.round(overallScore)
          });
        }

        return {
           runId: input.runId,
           periodEnd,
           scores: scoresToStore,
           factors
        };
      },
    },
    {
      name: "store",
      run: async (ctx: StepContext, input: { runId: string; periodEnd: string; scores: Array<{ metricKey: string, score: number }>; factors: FactorItem[] }) => {
        const { runId, periodEnd, scores, factors } = input;

        const now = new Date();
        const metricsRows = scores.map((s) => ({
          tenant_id: ctx.tenantId,
          task_id: "health-score",
          run_id: runId,
          metric_key: s.metricKey,
          dimensions: JSON.stringify({}),
          dimensions_hash: "none",
          value: s.score.toString(),
          period_date: periodEnd
        }));

        if (metricsRows.length > 0) {
          for (const row of metricsRows) {
              await ctx.db.insertInto("metrics")
                .values(row)
                .onConflict(oc => oc
                  .columns(["tenant_id", "metric_key", "dimensions_hash", "period_date"])
                  .doUpdateSet({
                    value: row.value,
                    run_id: row.run_id,
                    observed_at: now
                  })
                )
                .execute();
          }
        }

        if (factors.length > 0) {
          await ctx.db.updateTable("findings")
            .set({ resolved_at: now })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "health-score")
            .where("finding_type", "=", "health_score_factors")
            .where("resolved_at", "is", null)
            .execute();

          await ctx.db.insertInto("findings")
            .values({
              tenant_id: ctx.tenantId,
              task_id: "health-score",
              run_id: runId,
              finding_type: "health_score_factors",
              severity: "info",
              entity_url: null,
              detail: JSON.stringify(factors)
            })
            .execute();
        }

        ctx.logger.info("health-score: computed and stored", { scoresCount: scores.length });

        return { success: true };
      },
    },
  ],
};
