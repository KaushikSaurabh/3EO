"use client";

import { useRef, useState } from "react";
import { formatMetric, metricDate, type MetricFormat } from "@/lib/metric-trend";

interface TrendPointLike {
  x: number;
  y: number;
  time: number;
  period_date: string;
  value: number;
}

const VIEWBOX_WIDTH = 560;

// Real interactive trend chart: pointer hover and arrow-key navigation show
// an exact value tooltip, matching the Signal reference (signal.js's
// chart()) instead of relying on a per-point native <title> hover. Area
// fill is always on - every real page using this component (analytics
// pages, search/backlink series, Overview) is a non-"monitor" family by
// Signal's own area:family!=='monitor' rule, so there's no real caller
// that wants a bare line yet.
export function MetricChart({ points, path, areaPath, min, max, color, format, unit, headingId, description }: {
  points: TrendPointLike[]; path: string; areaPath: string; min: number; max: number;
  color: string; format: MetricFormat; unit?: string; headingId: string; description: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [selected, setSelected] = useState<number | null>(null);

  function nearestIndex(clientX: number) {
    const svg = svgRef.current;
    if (!svg || points.length === 0) return null;
    const box = svg.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * VIEWBOX_WIDTH;
    let closest = 0, closestDistance = Infinity;
    points.forEach((point, index) => {
      const distance = Math.abs(point.x - px);
      if (distance < closestDistance) { closestDistance = distance; closest = index; }
    });
    return closest;
  }

  function moveSelection(delta: number | "home" | "end") {
    setSelected((current) => {
      const base = current ?? points.length - 1;
      if (delta === "home") return 0;
      if (delta === "end") return points.length - 1;
      return Math.max(0, Math.min(points.length - 1, base + delta));
    });
  }

  const active = selected !== null ? points[selected] : null;

  return (
    <div className="analytics-chart-wrap">
      <svg
        ref={svgRef}
        className="analytics-chart"
        viewBox={`0 0 ${VIEWBOX_WIDTH} 210`}
        role="img"
        tabIndex={0}
        aria-labelledby={`${headingId}-chart-title ${headingId}-chart-description`}
        onPointerMove={(event) => setSelected(nearestIndex(event.clientX))}
        onPointerLeave={() => setSelected(null)}
        onFocus={() => setSelected((current) => current ?? points.length - 1)}
        onBlur={() => setSelected(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") { event.preventDefault(); moveSelection(-1); }
          else if (event.key === "ArrowRight") { event.preventDefault(); moveSelection(1); }
          else if (event.key === "Home") { event.preventDefault(); moveSelection("home"); }
          else if (event.key === "End") { event.preventDefault(); moveSelection("end"); }
          else if (event.key === "Escape") setSelected(null);
        }}
      >
        <title id={`${headingId}-chart-title`}>Trend. Use left and right arrows to inspect data.</title>
        <desc id={`${headingId}-chart-description`}>{description}</desc>
        {[max, (max + min) / 2, min].map((value, index) => (
          <g key={index}>
            <line x1="64" x2="542" y1={16 + index * 81} y2={16 + index * 81} className="analytics-gridline" />
            <text x="55" y={20 + index * 81} textAnchor="end" className="analytics-axis">{formatMetric(value, format, true)}</text>
          </g>
        ))}
        <defs>
          <linearGradient id={`${headingId}-area`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.18" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${headingId}-area)`} />
        <path d={path} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {points.map((point, index) => (
          <circle key={index} cx={point.x} cy={point.y} r={index === selected ? 4.5 : 3.5} fill={color} stroke="var(--paper)" strokeWidth="1" />
        ))}
        {points[0].time === points[points.length - 1].time ? (
          <text x="303" y="203" textAnchor="middle" className="analytics-axis">{metricDate(points[0].period_date)}</text>
        ) : (
          <>
            <text x="64" y="203" className="analytics-axis">{metricDate(points[0].period_date)}</text>
            <text x="542" y="203" textAnchor="end" className="analytics-axis">{metricDate(points[points.length - 1].period_date)}</text>
          </>
        )}
        {active ? <line x1={active.x} x2={active.x} y1="16" y2="178" className="analytics-hover-line" /> : null}
      </svg>
      {active ? (
        <div className="analytics-tooltip" role="status" style={{ left: `${(active.x / VIEWBOX_WIDTH) * 100}%` }}>
          <strong>{metricDate(active.period_date)}</strong>
          <span>{formatMetric(active.value, format, false, unit)}</span>
        </div>
      ) : null}
    </div>
  );
}
