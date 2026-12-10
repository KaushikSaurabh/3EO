import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { calendarMonth, daysEnding, reportPeriod, type Period } from "@/lib/live-report";
import { fetchFigures, latestFigureDay, type FigureSpec } from "@/lib/figures-data";
import { periodLabel, shortDate } from "@/lib/report-view";
import { TrendCard } from "@/components/TrendCard";
import { Change } from "@/components/Change";

/** One chart card: the stored figure, and how to word it. */
export interface FigureCard extends FigureSpec {
  show: (value: number) => string;
  /** Decimal places for the change line, and the unit written after it (" ms", " points"). */
  digits?: number;
  unit?: string;
  /** [word when the number went up, word when it went down], for example ["slower", "faster"]. */
  words?: [string, string];
  /** Published limits: at or better than `good` is Good, worse than `poor` is Poor. */
  good?: number;
  poor?: number;
  note?: string;
}

const HOW_LABEL = { sum: "in this period", mean: "average", latest: "latest reading" } as const;

function verdict(card: FigureCard, value: number): string | null {
  if (card.good === undefined || card.poor === undefined) return null;
  const pass = card.lowerIsBetter ? value <= card.good : value >= card.good;
  const fail = card.lowerIsBetter ? value > card.poor : value < card.poor;
  return pass ? "Good" : fail ? "Poor" : "Needs work";
}

/**
 * A page of figures: choose a period, see each figure for it with its change and its chart, then the days.
 * `groups` are rows of cards under an optional heading. `after` is anything the page adds below the charts.
 */
export async function FiguresPage({ title, description, navigation, route, searchParams, groups, after, sample = false }: {
  title: string; description: string; navigation?: ReactNode; route: string;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  groups: Array<{ heading?: string; cards: FigureCard[] }>;
  after?: (tenantId: string) => Promise<ReactNode> | ReactNode;
  /** These figures come from sample data: say so in the heading. */
  sample?: boolean;
}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const cards = groups.flatMap((g) => g.cards);
  const query = (await searchParams) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  // Readings arrive a day or more late, so "the last 28 days" ends on the newest day there is a reading for.
  const latest = (await latestFigureDay(db, tenant.id, cards.map((c) => c.key))) ?? todayIso;
  const period = reportPeriod({ from: one(query.from), to: one(query.to) }, today, daysEnding(latest, 28));
  const [{ previous, figures }, extra] = await Promise.all([fetchFigures(db, tenant.id, period, cards), after ? after(tenant.id) : null]);

  const hrefFor = (p: Period) => `${route}?from=${p.start}&to=${p.end}`;
  const choices: Array<{ label: string; period: Period }> = [
    { label: "Last 7 days", period: daysEnding(latest, 7) },
    { label: "Last 28 days", period: daysEnding(latest, 28) },
    { label: "Last 90 days", period: daysEnding(latest, 90) },
    ...[1, 2].map((back) => calendarMonth(today, back)).map((p) => ({ label: periodLabel(p), period: p })),
  ];
  const chosen = (p: Period) => p.start === period.start && p.end === period.end;
  const length = Math.round((Date.parse(period.end) - Date.parse(period.start)) / 86_400_000) + 1;
  const beforeText = periodLabel(previous).includes(" to ") ? `the ${length} days before` : periodLabel(previous);
  const any = figures.some((f) => f.points.length > 0);
  const figureOf = (card: FigureCard) => figures[cards.indexOf(card)]!;
  // Every day that has at least one reading, newest first, for the table.
  const days = Array.from(new Set(figures.flatMap((f) => f.points.map((p) => p.date)))).sort().reverse();

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>{title}{sample ? <span className="report-chip report-chip-sample search-sample">Sample data</span> : null}</h1>
      <p>{description}{sample ? " These figures are sample data, not real measurements, so do not act on them." : ""}</p>
    </header>
    {navigation}

    <nav className="studio-views" aria-label="Period">
      {choices.map((c) => <Link key={c.label} href={hrefFor(c.period)} aria-current={chosen(c.period) ? "page" : undefined}>{c.label}</Link>)}
    </nav>
    <div className="reports-controls">
      <form action={route} method="get" className="reports-dates">
        <label>From<input type="date" name="from" defaultValue={period.start} max={todayIso} required /></label>
        <label>To<input type="date" name="to" defaultValue={period.end} max={todayIso} required /></label>
        <button type="submit" className="findings-button">Show these dates</button>
      </form>
      <p className="activity-tile-meta">{any ? `${shortDate(period.start)} to ${shortDate(period.end)}, compared with ${beforeText}. Newest reading: ${shortDate(latest)}.` : "No readings in this period."}</p>
    </div>

    {groups.map((group, index) => <section key={group.heading ?? index} aria-label={group.heading ?? title}>
      {group.heading ? <h2 className="overview-section-title">{group.heading}</h2> : null}
      <div className="overview-charts search-charts">
        {group.cards.map((card) => {
          const figure = figureOf(card);
          const rating = figure.current === null ? null : verdict(card, figure.current);
          return <TrendCard key={`${card.key}-${card.series ?? ""}-${card.field ?? ""}`} href="#days" section="Every day" label={card.label} points={figure.points} show={card.show}
            lowerIsBetter={card.lowerIsBetter} empty={figure.current === null ? "No readings in this period." : "One reading in this period, so there is no line to draw."}
            value={figure.current === null ? undefined : <>{card.show(figure.current)}<span>{HOW_LABEL[card.how]}{rating ? ` · ${rating}` : ""}</span></>}
            change={figure.current === null ? undefined : <Change figure={{ current: figure.current, previous: figure.previous }} lowerIsBetter={card.lowerIsBetter} digits={card.digits ?? 0} unit={card.unit ?? ""} words={card.words} before={beforeText} />}
            note={card.note} />;
        })}
      </div>
    </section>)}

    {extra}

    <h2 id="days" className="overview-section-title">Every day</h2>
    {days.length ? <details className="queue-list">
      <summary>Show all {days.length} {days.length === 1 ? "day" : "days"}</summary>
      <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Every day">
        <table className="findings-table">
          <thead><tr><th scope="col">Date</th>{cards.map((card) => <th scope="col" className="report-num" key={`${card.key}-${card.series ?? ""}-${card.field ?? ""}`}>{card.label}</th>)}</tr></thead>
          <tbody>{days.map((date) => <tr key={date}>
            <td className="finding-date"><time dateTime={date}>{shortDate(date)}</time></td>
            {cards.map((card) => {
              const point = figureOf(card).points.find((p) => p.date === date);
              return <td className="report-num" key={`${card.key}-${card.series ?? ""}-${card.field ?? ""}`}>{point ? card.show(point.value) : <span className="finding-muted">No reading</span>}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </details> : <p className="finding-muted">No readings in this period.</p>}
  </div>;
}
