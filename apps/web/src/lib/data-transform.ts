export function transformMetricsForChart(metrics: { period_date: string; value: string }[]) {
  return metrics.map((m) => ({
    date: new Date(m.period_date).toLocaleDateString(),
    Clicks: parseInt(m.value, 10) || 0,
  }));
}
