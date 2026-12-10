import Link from "next/link";
import type { ReactNode } from "react";
import { shortDate } from "@/lib/report-view";

export interface TrendPoint { date: string; value: number }

// A small chart that is one link to the section holding the full figures. Hovering a point names its date and value.
// `value` replaces the latest reading with a period total; `change` is the line under it.
export function TrendCard({ href, section, label, points, show, lowerIsBetter = false, empty, note, value, change }: { href: string; section: string; label: string; points: TrendPoint[]; show: (v: number) => string; lowerIsBetter?: boolean; empty: string; note?: string; value?: ReactNode; change?: ReactNode }) {
  const first = points[0], last = points[points.length - 1];
  const width = 240, height = 56, pad = 3;
  const values = points.map((p) => p.value);
  const min = Math.min(...values), max = Math.max(...values);
  const step = points.length > 1 ? width / (points.length - 1) : width;
  // For a figure where lower is better (position in Google) the chart is flipped, so up always reads as better.
  const y = (v: number) => { const share = max === min ? 0.5 : (v - min) / (max - min); return pad + (lowerIsBetter ? share : 1 - share) * (height - pad * 2); };
  const coords = points.map((p, i) => `${(i * step).toFixed(1)},${y(p.value).toFixed(1)}`);
  return <Link href={href} className="activity-panel overview-chart">
    <div className="activity-tile-label">{label}</div>
    {first && last && points.length >= 2 ? <>
      <div className="overview-chart-value">{value ?? <>{show(last.value)}<span>{shortDate(last.date)}</span></>}</div>
      {change}
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${label}, ${shortDate(first.date)} to ${shortDate(last.date)}. ${lowerIsBetter ? "Best" : "Lowest"} ${show(min)}, ${lowerIsBetter ? "worst" : "highest"} ${show(max)}.`}>
        <path d={`M0,${height} L${coords.join(" L")} L${width},${height} Z`} className="overview-chart-area" />
        <path d={`M${coords.join(" L")}`} className="overview-chart-line" vectorEffect="non-scaling-stroke" />
        {points.map((p, i) => <rect key={p.date} x={i * step - step / 2} y="0" width={step} height={height} className="overview-chart-hit"><title>{`${shortDate(p.date)}: ${show(p.value)}`}</title></rect>)}
      </svg>
      <div className="overview-chart-range"><span>{shortDate(first.date)}</span><span>{lowerIsBetter ? `Best ${show(min)}, worst ${show(max)}` : `Lowest ${show(min)}, highest ${show(max)}`}</span></div>
    </> : last && value ? <>
      {/* One reading: the figure and its change still stand, there is only no line to draw. */}
      <div className="overview-chart-value">{value}</div>
      {change}
      <p className="finding-muted">{empty}</p>
    </> : <p className="finding-muted">{last ? `${show(last.value)} on ${shortDate(last.date)}. ` : ""}{empty}</p>}
    {note ? <div className="activity-tile-meta">{note}</div> : null}
    <span className="overview-chart-open">{section} →</span>
  </Link>;
}
