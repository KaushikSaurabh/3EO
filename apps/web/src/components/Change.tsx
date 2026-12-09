// The change against the period before, in words and with an arrow, so it never rests on colour alone.
export function Change({ figure, lowerIsBetter = false, digits = 0, before = "the previous 28 days", unit = "" }: { figure: { current: number; previous: number | null }; lowerIsBetter?: boolean; digits?: number; before?: string; unit?: string }) {
  if (figure.previous === null) return <div className="activity-tile-change overview-change-flat">No earlier period to compare yet</div>;
  const change = Number((figure.current - figure.previous).toFixed(digits));
  if (change === 0) return <div className="activity-tile-change overview-change-flat">Same as {before}</div>;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return <div className={`activity-tile-change ${better ? "overview-change-good" : "overview-change-bad"}`}>
    <span aria-hidden="true">{(lowerIsBetter ? better : change > 0) ? "▲" : "▼"}</span> {Math.abs(change).toFixed(digits)}{unit} {lowerIsBetter ? `places ${better ? "higher" : "lower"}` : change > 0 ? "more" : "fewer"} than {before}
  </div>;
}
