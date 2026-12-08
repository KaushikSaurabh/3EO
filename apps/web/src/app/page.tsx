import Link from "next/link";
import { db } from "@/lib/db";
import { fetchOverviewData, fetchOverviewExtras, type CoverageItem, type PeriodFigure, type TrendPoint } from "@/lib/overview-data";
import { fetchArticleUsage } from "@/lib/article-requests";
import { Sparkline } from "@/components/Sparkline";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { canManageOrganization } from "@/lib/auth-data";
import { buildActivity, fetchActivityRaw } from "@/lib/activity-data";
import { monthYear, shortDate } from "@/lib/report-view";
import { MetricTrend } from "@/components/AnalyticsPage";

// Live figures, rendered per request, never pre-rendered or cached at build time.
export const dynamic = "force-dynamic";

const PILLAR_NAME = { SEO: "Search (SEO)", AEO: "Answers (AEO)", GEO: "AI presence (GEO)" } as const;
const PILLAR_HREF = { SEO: "/search-analytics", AEO: "/answers/discovery-files", GEO: "/ai/citation-tracking" } as const;
const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const count = (n: number, one: string, many = `${one}s`) => `${whole.format(n)} ${n === 1 ? one : many}`;

// The change against the 28 days before, in words and with an arrow, so it never rests on colour alone.
function Change({ figure, lowerIsBetter = false, digits = 0 }: { figure: PeriodFigure; lowerIsBetter?: boolean; digits?: number }) {
  if (figure.previous === null) return <div className="activity-tile-change overview-change-flat">No earlier period to compare yet</div>;
  const change = Number((figure.current - figure.previous).toFixed(digits));
  if (change === 0) return <div className="activity-tile-change overview-change-flat">Same as the previous 28 days</div>;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return <div className={`activity-tile-change ${better ? "overview-change-good" : "overview-change-bad"}`}>
    <span aria-hidden="true">{change > 0 ? "▲" : "▼"}</span> {Math.abs(change).toFixed(digits)} {lowerIsBetter ? `places ${better ? "higher" : "lower"}` : change > 0 ? "more" : "fewer"} than the previous 28 days
  </div>;
}

// Google's published "good" and "poor" limits for each reading.
function Vital({ label, value, good, poor, show }: { label: string; value: number | null; good: number; poor: number; show: (v: number) => string }) {
  const verdict = value === null ? null : value <= good ? "Good" : value <= poor ? "Needs work" : "Poor";
  return <div>
    <dt>{label}</dt>
    <dd>{value === null ? "No data" : <>{show(value)} <span className={`activity-result ${verdict === "Good" ? "activity-result-good" : verdict === "Poor" ? "activity-result-bad" : "activity-result-warn"}`}>{verdict}</span></>}</dd>
  </div>;
}

function coverageStatus(item: CoverageItem, today: string): { text: string; tone: string } {
  const parts = [item.issues ? count(item.issues, "open issue") : "", item.drafts ? `${count(item.drafts, "draft")} to review` : ""].filter(Boolean);
  if (parts.length) return { text: parts.join(", "), tone: item.urgent ? "bad" : item.issues ? "warn" : "info" };
  if (item.checked) return { text: "No open issues", tone: "good" };
  // A date that has already passed means the check is due on the next run, which is today.
  return { text: !item.firstCheck ? "Not checked yet" : item.firstCheck <= today ? "First check today" : `First check ${shortDate(item.firstCheck)}`, tone: "info" };
}

// A small chart that is one link to the section holding the full figures. Hovering a point names its date and value.
function TrendCard({ href, section, label, points, show, lowerIsBetter = false, empty, note }: { href: string; section: string; label: string; points: TrendPoint[]; show: (v: number) => string; lowerIsBetter?: boolean; empty: string; note?: string }) {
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
      <div className="overview-chart-value">{show(last.value)}<span>{shortDate(last.date)}</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`${label}, ${shortDate(first.date)} to ${shortDate(last.date)}. ${lowerIsBetter ? "Best" : "Lowest"} ${show(min)}, ${lowerIsBetter ? "worst" : "highest"} ${show(max)}.`}>
        <path d={`M0,${height} L${coords.join(" L")} L${width},${height} Z`} className="overview-chart-area" />
        <path d={`M${coords.join(" L")}`} className="overview-chart-line" vectorEffect="non-scaling-stroke" />
        {points.map((p, i) => <rect key={p.date} x={i * step - step / 2} y="0" width={step} height={height} className="overview-chart-hit"><title>{`${shortDate(p.date)}: ${show(p.value)}`}</title></rect>)}
      </svg>
      <div className="overview-chart-range"><span>{shortDate(first.date)}</span><span>{lowerIsBetter ? `Best ${show(min)}, worst ${show(max)}` : `Lowest ${show(min)}, highest ${show(max)}`}</span></div>
    </> : <p className="finding-muted">{last ? `${show(last.value)} on ${shortDate(last.date)}. ` : ""}{empty}</p>}
    {note ? <div className="activity-tile-meta">{note}</div> : null}
    <span className="overview-chart-open">{section} →</span>
  </Link>;
}

function ScoreRing({ score }: { score: number }) {
  const radius = 52;
  const around = 2 * Math.PI * radius;
  return <svg className="overview-ring" viewBox="0 0 120 120" role="img" aria-label={`Health score ${Math.round(score)} out of 100`}>
    <circle cx="60" cy="60" r={radius} className="overview-ring-track" />
    <circle cx="60" cy="60" r={radius} className="overview-ring-value" strokeDasharray={`${(Math.min(100, Math.max(0, score)) / 100) * around} ${around}`} transform="rotate(-90 60 60)" />
    <text x="60" y="64" textAnchor="middle" className="overview-ring-number">{Math.round(score)}</text>
    <text x="60" y="82" textAnchor="middle" className="overview-ring-unit">out of 100</text>
  </svg>;
}

export default async function OverviewPage() {
  const brand = await fetchPilotTenant(db);
  if (!brand) {
    return (
      <div>
        <h1>No brand available</h1>
        <p className="finding-muted">Your account has not been given access to a brand yet.</p>
      </div>
    );
  }
  const now = new Date();
  const [data, extras, activityRaw, articles] = await Promise.all([
    fetchOverviewData(db, brand), fetchOverviewExtras(db, brand.id), fetchActivityRaw(db, brand.id, now), fetchArticleUsage(db, brand.id, now),
  ]);
  const impressionsTrend = [...data.impressionsSeries].sort((a, b) => a.period_date.localeCompare(b.period_date)).slice(-28).map((p) => Number(p.value));
  const scoreOf = (pillar: string) => health.pillars.find((p) => p.pillar === pillar)?.score ?? null;
  const activity = activityRaw ? buildActivity(activityRaw, { now, manager: canManageOrganization(brand.role) }) : null;
  const { health, search } = data;
  const waiting = activity?.waiting ?? { drafts: 0, reports: 0, openIssues: 0 };
  const toReview = waiting.drafts + waiting.reports;
  const problems = activity?.problems ?? [];
  const today = now.toISOString().slice(0, 10);
  const searchSource = search ? `Google Search Console, 28 days to ${shortDate(search.through)}` : "No data from Google Search Console yet";

  return (
    <div className="findings-page activity-page overview-page">
      <header className="findings-heading">
        <div className="finding-tenant">{data.tenant.name}</div>
        <h1>Overview</h1>
        <p>
          {health.overall !== null ? `Health is ${Math.round(health.overall)} out of 100. ` : ""}
          {data.openIssues ? `${count(data.openIssues, "open issue")} on the site` : "No open issues on the site"}
          {toReview ? `, and ${count(toReview, "item")} waiting for your review.` : "."}
        </p>
      </header>

      <section className="activity-panel overview-health" aria-label="Health">
        <div className="overview-health-score">
          {health.overall !== null ? <ScoreRing score={health.overall} /> : <p className="finding-muted">The first health score is worked out after the first month of checks.</p>}
          {health.asOf ? <div className="activity-tile-meta">Based on data up to {shortDate(health.asOf)}</div> : null}
          <Link href="/composite-health">How the score is built →</Link>
        </div>
        <ul className="overview-pillars">
          {health.pillars.map((p) => <li key={p.pillar}>
            <div className="overview-pillar-head">
              <Link href={PILLAR_HREF[p.pillar]}>{PILLAR_NAME[p.pillar]}</Link>
              {p.limited ? <span className="report-chip">Limited data</span> : null}
              <strong>{p.score === null ? "No score yet" : Math.round(p.score)}</strong>
            </div>
            <div className="activity-area-bar"><span style={{ width: `${p.score ?? 0}%` }} /></div>
            <div className="activity-tile-meta">
              {p.score === null ? "Scored after the first month of checks." : p.heldBackBy ? `Held back most by ${p.heldBackBy}.` : "Nothing is holding this back."}
            </div>
            {p.parts ? <dl className="overview-parts">
              <div><dt>Open issues</dt><dd>{Math.round(p.parts.issues)}</dd></div>
              <div><dt>Recent trends</dt><dd>{Math.round(p.parts.trends)}</dd></div>
              <div><dt>Current data</dt><dd>{Math.round(p.parts.current)}</dd></div>
            </dl> : null}
          </li>)}
        </ul>
        {/* Mirrors WEIGHT_FINDINGS, WEIGHT_TRENDS and WEIGHT_FRESHNESS in packages/tasks/src/health-score. */}
        <p className="activity-note overview-formula">How each score is worked out: 50% open issues, 30% recent trends, 20% how current the data is. Each part is out of 100. The overall score is the average of the three areas.</p>
      </section>

      <section className="activity-tiles" aria-label="Search and site speed">
        <Link href="/search-analytics" className="activity-tile overview-tile-link">
          <div className="activity-tile-label">Times shown in Google</div>
          <div className="activity-tile-value overview-with-spark">{search ? whole.format(search.impressions.current) : "No data"}<Sparkline values={impressionsTrend} color="var(--accent)" /></div>
          {search ? <Change figure={search.impressions} /> : null}
          <div className="activity-tile-meta">{searchSource}</div>
        </Link>
        <Link href="/search-analytics" className="activity-tile overview-tile-link">
          <div className="activity-tile-label">Clicks from Google</div>
          <div className="activity-tile-value overview-with-spark">{search ? whole.format(search.clicks.current) : "No data"}<Sparkline values={extras.clicksTrend} color="var(--accent)" /></div>
          {search ? <Change figure={search.clicks} /> : null}
          <div className="activity-tile-meta">{searchSource}</div>
        </Link>
        <Link href="/search-analytics" className="activity-tile overview-tile-link">
          <div className="activity-tile-label">Average position in Google (1 is the top)</div>
          <div className="activity-tile-value overview-with-spark">{search ? search.position.current.toFixed(1) : "No data"}<Sparkline values={extras.positionTrend.map((v) => -v)} color="var(--accent)" /></div>
          {search ? <Change figure={search.position} lowerIsBetter digits={1} /> : null}
          <div className="activity-tile-meta">{searchSource}</div>
        </Link>
        <Link href="/technical/core-web-vitals" className="activity-tile overview-tile-link">
          <div className="activity-tile-label">Page speed on phones</div>
          <div className="activity-tile-value">{data.pageSpeed === null ? "No data" : <>{Math.round(data.pageSpeed)}<span className="overview-of">/100</span></>}</div>
          <div className="activity-tile-change overview-change-flat">{data.pageSpeed === null ? "" : data.pageSpeed >= 90 ? "Fast" : data.pageSpeed >= 50 ? "Needs work" : "Slow"}</div>
          <div className="activity-tile-meta">{data.pageSpeedAsOf ? `Google PageSpeed test, ${shortDate(data.pageSpeedAsOf)}` : "Google PageSpeed test"}</div>
        </Link>
      </section>

      <div className="activity-split">
        <div>
        <section className="activity-panel overview-trend">
          <MetricTrend
            metric={{ key: "gsc_impressions", label: "Times shown in Google, by day", description: `How often the site appeared in Google results${search ? `, up to ${shortDate(search.through)}` : ""}.`, format: "number", color: "var(--accent)" }}
            series={data.impressionsSeries}
          />
          <p className="activity-note"><Link href="/search-analytics">Open Search analytics →</Link></p>
        </section>
        <section className="activity-panel">
          <h2>What to fix first</h2>
          {data.topIssues.length ? <>
            <ul className="overview-issues">
              {data.topIssues.map((issue) => <li key={issue.type}>
                <span className={`activity-result ${issue.urgent ? "activity-result-bad" : "activity-result-warn"}`}><span className="visually-hidden">{issue.urgent ? "Urgent: " : ""}</span>{issue.title}</span>
                <span className="overview-issue-count">{issue.count > 1 ? `${whole.format(issue.count)} places` : "1 place"}{issue.area ? ` · ${issue.area === "Cross" ? "All areas" : issue.area}` : ""}</span>
                {issue.href ? <Link href={issue.href}>See it<span className="visually-hidden">: {issue.title}</span></Link> : null}
                {issue.why ? <p className="overview-issue-why">{issue.why}</p> : null}
                {issue.fix ? <details className="overview-issue-fix"><summary>How to fix it</summary><p>{issue.fix}</p></details> : null}
              </li>)}
            </ul>
            <p className="activity-note">Most urgent first. <Link href="/opportunities">Open the work queue for all {count(data.openIssues, "open issue")}</Link></p>
          </> : <p className="finding-muted">No open issues on the site.</p>}
        </section>
        </div>

        <div>
          <section className="activity-panel">
            <h2>Needs you</h2>
            {toReview + waiting.openIssues + problems.length === 0 ? <p className="finding-muted">Nothing needs you right now.</p> : <ul className="activity-actions">
              {problems.map((problem) => <li key={problem.key} className="activity-action-problem">
                <div><strong>{problem.check}</strong><span>{problem.meaning}</span></div>
              </li>)}
              {waiting.drafts ? <li>
                <div><strong>{count(waiting.drafts, "draft")}</strong><span>ready for your review</span></div>
                <Link href="/studio?status=pending_review" className="findings-button">Review drafts</Link>
              </li> : null}
              {waiting.reports ? <li>
                <div><strong>{count(waiting.reports, "report")}</strong><span>ready to read and approve</span></div>
                <Link href="/reports" className="findings-button">Open reports</Link>
              </li> : null}
              {data.latestReport ? <li>
                <div><strong>{monthYear(data.latestReport.periodStart)} report</strong><span>the latest monthly report</span></div>
                <Link href={`/studio/${data.latestReport.id}`} className="findings-button overview-button-quiet">Read it</Link>
              </li> : null}
            </ul>}
          </section>
        <section className="activity-panel">
          <h2>Articles this month</h2>
          <div className="overview-allowance">
            <div><strong>{articles.used} of {articles.cap}</strong><span>requested in {articles.monthLabel}</span></div>
            <Link href="/studio/articles" className="findings-button">{articles.remaining > 0 ? "Request an article" : "See your articles"}</Link>
          </div>
          <div className="activity-meter" role="img" aria-label={`${articles.used} of ${articles.cap} articles requested this month`}><span style={{ width: `${articles.cap ? Math.min(100, (articles.used / articles.cap) * 100) : 0}%` }} /></div>
        </section>

        <section className="activity-panel">
          <h2>Site speed on phones</h2>
          <dl className="overview-work overview-vitals">
            <Vital label="Main content appears in" value={extras.vitals.lcp} good={2500} poor={4000} show={(v) => `${(v / 1000).toFixed(1)} s`} />
            <Vital label="Responds to a tap in" value={extras.vitals.inp} good={200} poor={500} show={(v) => `${whole.format(v)} ms`} />
            <Vital label="Layout shift while loading" value={extras.vitals.cls} good={0.1} poor={0.25} show={(v) => v.toFixed(2)} />
          </dl>
          <p className="activity-note"><Link href="/technical/core-web-vitals">Core Web Vitals</Link></p>
        </section>

        <section className="activity-panel">
          <h2>Work done for you</h2>
          {activity && activity.hasAnyRun ? <>
            <dl className="overview-work">
              <div><dt>Checks completed</dt><dd>{whole.format(activity.totals.completed)}</dd></div>
              <div><dt>Drafts and reports prepared</dt><dd>{whole.format(activity.totals.prepared)}</dd></div>
              <div><dt>Issues resolved</dt><dd>{whole.format(activity.totals.resolvedIssues)}</dd></div>
            </dl>
            <p className="activity-note">Last 30 days.{activity.summary.nextCheck ? ` Next check: ${activity.summary.nextCheck}.` : ""} <Link href="/activity">See all activity</Link></p>
          </> : <p className="finding-muted">No checks have run yet.{activity?.summary.nextCheck ? ` The first checks are scheduled for ${activity.summary.nextCheck}.` : ""}</p>}
        </section>
        </div>
      </div>

      <section aria-label="Trends">
        <h2 className="overview-section-title">Trends</h2>
        <div className="overview-charts">
          <TrendCard href="/search-analytics" section="Search analytics" label="Average position in Google" points={extras.charts.position} show={(v) => v.toFixed(1)} lowerIsBetter empty="The line appears after the second day of data." note="1 is the top result, so a rising line is an improvement." />
          <TrendCard href="/search-analytics" section="Search analytics" label="Share of views that became clicks" points={extras.charts.clickRate} show={(v) => `${(v * 100).toFixed(1)}%`} empty="The line appears after the second day of data." />
          <TrendCard href="/ga4-analytics" section="GA4 analytics" label="Visits to the site" points={extras.charts.visits} show={(v) => whole.format(v)} empty="The line appears after the second reading." />
          <TrendCard href="/technical/core-web-vitals" section="Core Web Vitals" label="Page speed on phones, out of 100" points={extras.charts.phoneSpeed} show={(v) => whole.format(v)} empty="The line appears after the second test." />
          <TrendCard href="/activity" section="Activity" label="Checks completed, by day" points={(activity?.days ?? []).map((d) => ({ date: d.key, value: d.completed }))} show={(v) => whole.format(v)} empty="No checks have run yet." />
          <TrendCard href="/composite-health" section="Composite health" label="Health score, out of 100" points={extras.charts.health} show={(v) => whole.format(v)} empty="The line appears after the second score." />
        </div>
      </section>

      <section className="activity-panel">
        <h2>Everything being watched</h2>
        <div className="overview-coverage">
          {extras.coverage.map((column) => <div key={column.pillar}>
            <h3><Link href={PILLAR_HREF[column.pillar]}>{PILLAR_NAME[column.pillar]}</Link>{scoreOf(column.pillar) !== null ? <strong>{Math.round(scoreOf(column.pillar)!)}</strong> : null}</h3>
            {column.items.length ? <ul>
              {column.items.map((item) => {
                const status = coverageStatus(item, today);
                return <li key={item.href ?? item.label}>
                  {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
                  <span className={`activity-result activity-result-${status.tone}`}>{status.text}</span>
                  {item.sample ? <span className="report-chip report-chip-sample">Sample data</span> : null}
                </li>;
              })}
            </ul> : <p className="finding-muted">Nothing is scheduled for this area yet.</p>}
          </div>)}
        </div>
      </section>
    </div>
  );
}
