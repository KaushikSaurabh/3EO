// The change against the period before, in words and with an arrow, so it never rests on colour alone.
// `words` names the two directions for the figure ("faster"/"slower", "higher"/"lower"); without it a count
// reads "more"/"fewer" and a search position reads "places higher"/"places lower".
export function Change({ figure, lowerIsBetter = false, digits = 0, before = "the previous 28 days", unit = "", words }: {
  figure: { current: number; previous: number | null }; lowerIsBetter?: boolean; digits?: number; before?: string; unit?: string;
  /** [word when the number went up, word when it went down] */
  words?: [string, string];
}) {
  if (figure.previous === null) return <div className="activity-tile-change overview-change-flat">No earlier period to compare yet</div>;
  const change = Number((figure.current - figure.previous).toFixed(digits));
  if (change === 0) return <div className="activity-tile-change overview-change-flat">Same as {before}</div>;
  const better = lowerIsBetter ? change < 0 : change > 0;
  const word = words ? (change > 0 ? words[0] : words[1]) : lowerIsBetter ? `places ${better ? "higher" : "lower"}` : change > 0 ? "more" : "fewer";
  return <div className={`activity-tile-change ${better ? "overview-change-good" : "overview-change-bad"}`}>
    <span aria-hidden="true">{(lowerIsBetter ? better : change > 0) ? "▲" : "▼"}</span> {Math.abs(change).toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits })}{unit} {word} than {before}
  </div>;
}
