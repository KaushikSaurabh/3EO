import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { calendarMonth, daysEnding, reportPeriod, type Period } from "@/lib/live-report";
import { byWeekday, fetchSearchAnalytics, latestSearchDay } from "@/lib/search-analytics-data";
import { periodLabel, shortDate } from "@/lib/report-view";
import { SearchNav } from "@/components/SearchNav";
import { TrendCard } from "@/components/TrendCard";
import { Change } from "@/components/Change";

export const dynamic = "force-dynamic";

const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const hrefFor = (p: Period) => `/search-analytics?from=${p.start}&to=${p.end}`;
// Google's first results page holds ten results.
const FIRST_PAGE = 10;

export default async function SearchAnalyticsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const query = (await searchParams) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  // Google reports search figures a few days late, so "the last 28 days" ends on the newest day it has reported.
  const latest = (await latestSearchDay(db, tenant.id)) ?? todayIso;
  const period = reportPeriod({ from: one(query.from), to: one(query.to) }, today, daysEnding(latest, 28));
  const data = await fetchSearchAnalytics(db, tenant.id, period);
  const { totals, before, days } = data;

  const choices: Array<{ label: string; period: Period }> = [
    { label: "Last 7 days", period: daysEnding(latest, 7) },
    { label: "Last 28 days", period: daysEnding(latest, 28) },
    { label: "Last 90 days", period: daysEnding(latest, 90) },
    ...[1, 2].map((back) => calendarMonth(today, back)).map((p) => ({ label: periodLabel(p), period: p })),
  ];
  const chosen = (p: Period) => p.start === period.start && p.end === period.end;
  // "October 2026" when the period before is a whole month, otherwise "the 28 days before".
  const length = Math.round((Date.parse(period.end) - Date.parse(period.start)) / 86_400_000) + 1;
  const beforeText = periodLabel(data.previous).includes(" to ") ? `the ${length} days before` : periodLabel(data.previous);
  const compare = before.days > 0;
  const figure = (current: number | null, previous: number | null) => ({ current: current ?? 0, previous: compare ? previous : null });

  const series = (pick: (d: (typeof days)[number]) => number | null) => days.map((d) => ({ date: d.date, value: pick(d) })).filter((p): p is { date: string; value: number } => p.value !== null);
  const ranked = days.filter((d) => d.shown > 0 && d.position !== null && d.position > 0);
  const firstPage = ranked.filter((d) => d.position! <= FIRST_PAGE).length;
  const best = (pick: (d: (typeof days)[number]) => number) => [...days].sort((a, b) => pick(b) - pick(a))[0];
  const bestShown = best((d) => d.shown), bestClicks = best((d) => d.clicks);
  const weekdays = byWeekday(days);
  const busiest = Math.max(...weekdays.map((w) => w.average), 0);
  const empty = "Fewer than two days of data in this period.";

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Search analytics</h1>
      <p>{days.length ? `How the site did in Google Search from ${shortDate(period.start)} to ${shortDate(period.end)}${compare ? `, compared with ${beforeText}` : ""}.` : "Google has not reported any search figures for this period."}</p>
    </header>
    <SearchNav current="analytics" />

    <nav className="studio-views" aria-label="Period">
      {choices.map((c) => <Link key={c.label} href={hrefFor(c.period)} aria-current={chosen(c.period) ? "page" : undefined}>{c.label}</Link>)}
    </nav>
    <div className="reports-controls">
      <form action="/search-analytics" method="get" className="reports-dates">
        <label>From<input type="date" name="from" defaultValue={period.start} max={todayIso} required /></label>
        <label>To<input type="date" name="to" defaultValue={period.end} max={todayIso} required /></label>
        <button type="submit" className="findings-button">Show these dates</button>
      </form>
      <p className="activity-tile-meta">Google Search Console. Its newest figures are for {shortDate(latest)}.</p>
    </div>

    <section aria-label="The period in figures">
      <div className="overview-charts search-charts">
        <TrendCard href="#days" section="Every day" label="Times shown in Google" points={series((d) => d.shown)} show={(v) => whole.format(v)} empty={empty}
          value={<>{whole.format(totals.shown)}<span>in this period</span></>} change={<Change figure={figure(totals.shown, before.shown)} before={beforeText} />} />
        <TrendCard href="#days" section="Every day" label="Clicks from Google" points={series((d) => d.clicks)} show={(v) => whole.format(v)} empty={empty}
          value={<>{whole.format(totals.clicks)}<span>in this period</span></>} change={<Change figure={figure(totals.clicks, before.clicks)} before={beforeText} />} />
        <TrendCard href="#days" section="Every day" label="Share of views that became clicks" points={series((d) => (d.shown ? d.clicks / d.shown : null))} show={percent} empty={empty}
          value={totals.clickRate === null ? undefined : <>{percent(totals.clickRate)}<span>in this period</span></>}
          change={totals.clickRate === null ? undefined : <Change figure={figure(totals.clickRate * 100, before.clickRate === null ? null : before.clickRate * 100)} digits={1} unit=" points" before={beforeText} />} />
        <TrendCard href="#days" section="Every day" label="Average position in Google" points={series((d) => (d.shown > 0 && d.position ? d.position : null))} show={(v) => v.toFixed(1)} lowerIsBetter empty={empty}
          value={totals.position === null ? undefined : <>{totals.position.toFixed(1)}<span>in this period</span></>}
          change={totals.position === null ? undefined : <Change figure={figure(totals.position, before.position)} lowerIsBetter digits={1} before={beforeText} />}
          note="1 is the top result, so a rising line is an improvement." />
      </div>
    </section>

    <div className="activity-split">
      <section className="activity-panel">
        <h2>What the period shows</h2>
        {days.length ? <dl className="overview-work">
          <div><dt>Days on the first page of Google (average position {FIRST_PAGE} or better)</dt><dd>{firstPage} of {ranked.length}</dd></div>
          <div><dt>Days with at least one click</dt><dd>{days.filter((d) => d.clicks > 0).length} of {days.length}</dd></div>
          {bestShown && bestShown.shown > 0 ? <div><dt>Most views in one day</dt><dd>{whole.format(bestShown.shown)} <span className="overview-of">on {shortDate(bestShown.date)}</span></dd></div> : null}
          {bestClicks && bestClicks.clicks > 0 ? <div><dt>Most clicks in one day</dt><dd>{whole.format(bestClicks.clicks)} <span className="overview-of">on {shortDate(bestClicks.date)}</span></dd></div> : null}
          <div><dt>Open issues from the Google and sitemap checks</dt><dd>{data.openIssues}</dd></div>
        </dl> : <p className="finding-muted">No figures for this period.</p>}
        <p className="activity-note">{data.openIssues ? <Link href="/technical/gsc-health">See what is holding the site back in Google</Link> : "Nothing from the Google or sitemap checks is open."}</p>
      </section>
      <div>
        <section className="activity-panel">
          <h2>Views by day of the week</h2>
          <ul className="activity-areas search-weekdays">
            {weekdays.map((w) => <li key={w.day}>
              <span>{w.day}</span>
              <span className="activity-area-bar"><span style={{ width: `${busiest ? (w.average / busiest) * 100 : 0}%` }} /></span>
              <strong>{w.average.toFixed(w.average < 10 ? 1 : 0)}</strong>
            </li>)}
          </ul>
          <p className="activity-note">Average times shown per day.</p>
        </section>
      </div>
    </div>

    <h2 id="days" className="overview-section-title">Every day</h2>
    {days.length ? <details className="queue-list">
      <summary>Show all {days.length} days</summary>
      <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Every day">
        <table className="findings-table">
          <thead><tr><th scope="col">Date</th><th scope="col" className="report-num">Times shown</th><th scope="col" className="report-num">Clicks</th><th scope="col" className="report-num">Click rate</th><th scope="col" className="report-num">Average position</th></tr></thead>
          <tbody>{[...days].reverse().map((d) => <tr key={d.date}>
            <td className="finding-date"><time dateTime={d.date}>{shortDate(d.date)}</time></td>
            <td className="report-num">{whole.format(d.shown)}</td><td className="report-num">{whole.format(d.clicks)}</td>
            <td className="report-num">{d.shown ? percent(d.clicks / d.shown) : <span className="finding-muted">Not shown</span>}</td>
            <td className="report-num">{d.shown > 0 && d.position ? d.position.toFixed(1) : <span className="finding-muted">Not shown</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details> : <p className="finding-muted">No figures for this period.</p>}
  </div>;
}
