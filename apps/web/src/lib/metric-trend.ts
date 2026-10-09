import type { MetricPoint } from "./metrics-data";

export type MetricFormat = "number" | "percent" | "score";
const DAY = 86_400_000;

export function metricDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

export function formatMetric(value: number, format: MetricFormat, compact = false, unit?: string) {
  const formatted = new Intl.NumberFormat("en-GB", {
    style: format === "percent" ? "percent" : "decimal",
    notation: compact && format !== "percent" ? "compact" : "standard",
    maximumFractionDigits: compact ? 2 : format === "percent" ? 4 : 6,
  }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

// Presentation only: no query, inferred totals, interpolation or missing-day fill.
export function prepareTrend(series: MetricPoint[], format: MetricFormat) {
  if (series.length === 0) return null;
  const observations = series.map((point) => {
    const time = Date.parse(`${point.period_date}T00:00:00Z`);
    const value = Number(point.value);
    if (!Number.isFinite(time) || !Number.isFinite(value) || !point.value.trim() ||
        new Date(time).toISOString().slice(0, 10) !== point.period_date) {
      throw new Error("Metric contains an invalid recorded date or numeric value.");
    }
    return { ...point, storedValue: point.value, value, time };
  }).sort((a, b) => a.time - b.time);

  const ambiguousDates = new Set(observations.map((point) => point.time)).size !== observations.length;
  const min = Math.min(0, ...observations.map((point) => point.value));
  const max = Math.max(format === "score" ? 100 : format === "percent" ? 0.01 : 1,
    ...observations.map((point) => point.value));
  const start = observations[0].time;
  const end = observations[observations.length - 1].time;
  const points = observations.map((point) => ({
    ...point,
    x: end === start ? 303 : 64 + (point.time - start) / (end - start) * 478,
    y: 178 - (point.value - min) / (max - min) * 162,
  }));
  const path = points.map((point, index) => {
    const connected = !ambiguousDates && index > 0 && point.time - points[index - 1].time === DAY;
    return `${connected ? "L" : "M"}${point.x.toFixed(2)},${point.y.toFixed(2)}`;
  }).join(" ");

  // Area fill follows the same connected-day segments as the line above -
  // each run of consecutive days closes down to the baseline (y at the
  // chart's own min, always 178 given the y() scale) as its own filled
  // shape, instead of one path spanning gaps it shouldn't visually bridge.
  const BASELINE_Y = 178;
  let areaPath = "";
  points.forEach((point, index) => {
    const connected = !ambiguousDates && index > 0 && point.time - points[index - 1].time === DAY;
    if (!connected) {
      if (index > 0) areaPath += `L${points[index - 1].x.toFixed(2)},${BASELINE_Y} Z `;
      areaPath += `M${point.x.toFixed(2)},${BASELINE_Y} L${point.x.toFixed(2)},${point.y.toFixed(2)} `;
    } else {
      areaPath += `L${point.x.toFixed(2)},${point.y.toFixed(2)} `;
    }
  });
  areaPath += `L${points[points.length - 1].x.toFixed(2)},${BASELINE_Y} Z`;

  return { points, path, areaPath, min, max, ambiguousDates };
}
