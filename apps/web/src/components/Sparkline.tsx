// Minimal trend sparkline for compact rows (Overview's pillar breakdown),
// matching Signal's spark:true chart mode. Deliberately non-interactive -
// the full interactive MetricChart already exists for the primary trend
// one click away, this is just a visual shape indicator.
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const width = 72, height = 24;
  const min = Math.min(...values), max = Math.max(...values);
  const x = (index: number) => (index / (values.length - 1)) * width;
  const y = (value: number) => (max === min ? height / 2 : height - ((value - min) / (max - min)) * height);
  const coords = values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  const line = `M${coords.join(" L")}`;
  const area = `M${x(0).toFixed(1)},${height} L${coords.join(" L")} L${x(values.length - 1).toFixed(1)},${height} Z`;
  return (
    <svg className="pillar-sparkline" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={area} fill={color} opacity="0.15" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
