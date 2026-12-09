import { webUrl } from "@/lib/finding-presentation";
import { TIER_TEXT, periodLabel, plural, shortDate, type AuditIssueView, type AuditReportView as Report, type Tier } from "@/lib/report-view";

const TIERS: Tier[] = ["attention", "worth", "info"];

function Issue({ issue }: { issue: AuditIssueView }) {
  const link = issue.entityUrl ? webUrl(issue.entityUrl) : null;
  return <article className="report-issue">
    <h4>{issue.title}</h4>
    {issue.entityUrl ? <p className="report-where">{link ? <a href={link} target="_blank" rel="noopener noreferrer">{issue.entityUrl}<span className="visually-hidden"> (opens in a new tab)</span></a> : issue.entityUrl}</p> : null}
    {issue.why || issue.fix || issue.note ? <dl className="report-issue-facts">
      {issue.why ? <div><dt>What it means</dt><dd>{issue.why}</dd></div> : null}
      {issue.fix ? <div><dt>What to do</dt><dd>{issue.fix}</dd></div> : null}
      {issue.note ? <div><dt>The check reported</dt><dd>{issue.note}</dd></div> : null}
    </dl> : null}
    <p className="report-help">Found by {issue.taskLabel}. First seen {shortDate(issue.firstSeen)}, last seen {shortDate(issue.lastSeen)}{issue.occurrences > 1 ? `, recorded ${issue.occurrences} times` : ""}.{issue.newInPeriod ? " New this period." : ""}</p>
  </article>;
}

// Three or more issues of the same kind (15 missing AI files, say) share one explanation, so the same
// paragraph is not repeated 15 times; the affected addresses are listed instead.
const GROUP_AT = 3;

function IssueGroup({ issues }: { issues: AuditIssueView[] }) {
  const first = issues[0]!;
  const firstSeen = issues.map((i) => i.firstSeen).sort()[0]!;
  const lastSeen = issues.map((i) => i.lastSeen).sort().at(-1)!;
  return <article className="report-issue">
    <h4>{first.title} <span className="report-chip">{issues.length} affected</span></h4>
    <dl className="report-issue-facts">
      {first.why ? <div><dt>What it means</dt><dd>{first.why}</dd></div> : null}
      {first.fix ? <div><dt>What to do</dt><dd>{first.fix}</dd></div> : null}
    </dl>
    <ul className="report-urls" aria-label="Affected addresses">{issues.map((i) => {
      const link = i.entityUrl ? webUrl(i.entityUrl) : null;
      return <li key={i.entityUrl ?? i.note ?? i.title}>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{i.entityUrl}<span className="visually-hidden"> (opens in a new tab)</span></a> : (i.entityUrl ?? i.note ?? "Whole site")}</li>;
    })}</ul>
    <p className="report-help">Found by {first.taskLabel}. First seen {shortDate(firstSeen)}, last seen {shortDate(lastSeen)}.{issues.some((i) => i.newInPeriod) ? " New this period." : ""}</p>
  </article>;
}

function IssueList({ issues }: { issues: AuditIssueView[] }) {
  const byKind = new Map<string, AuditIssueView[]>();
  for (const i of issues) byKind.set(`${i.taskId}|${i.findingType}`, [...(byKind.get(`${i.taskId}|${i.findingType}`) ?? []), i]);
  return <>{Array.from(byKind.values()).map((g) => g.length >= GROUP_AT
    ? <IssueGroup key={`${g[0]!.taskId}-${g[0]!.findingType}`} issues={g} />
    : g.map((i) => <Issue key={`${i.taskId}-${i.findingType}-${i.entityUrl ?? ""}`} issue={i} />))}</>;
}

// Distinct problems in plain language, most serious first. The report task already grouped duplicates;
// this component only words and lays them out.
export function AuditReportView({ report, embedded = false }: { report: Report; embedded?: boolean }) {
  const s = report.summary;
  const open = report.issues.filter((i) => i.status === "open");
  const resolved = report.issues.filter((i) => i.status === "resolved");
  return <section className="studio-content report" aria-labelledby={embedded ? "audit-heading" : "report-heading"}>
    <h2 id={embedded ? "audit-heading" : "report-heading"} className={embedded ? "visually-hidden" : undefined}>Site audit for {periodLabel(report.period)}</h2>
    {embedded ? null : <dl className="report-tiles">
      <div><dt>Open issues</dt><dd>{s.openIssues}</dd></div>
      <div><dt>Need attention</dt><dd>{s.openByTier.attention}</dd></div>
      <div><dt>First seen this period</dt><dd>{s.newInPeriod}</dd></div>
      <div><dt>Resolved</dt><dd>{s.resolvedIssues}</dd></div>
    </dl>}
    {s.openIssues === 0
      ? <p className="report-summary">No open issues. Everything the checks looked at is passing.</p>
      : <p className="report-summary">{plural(s.openIssues, "open issue")}: {s.openByTier.attention} {s.openByTier.attention === 1 ? "needs" : "need"} attention, {s.openByTier.worth} worth fixing and {s.openByTier.info} for information. {s.resolvedIssues} resolved{s.newInPeriod ? `, ${s.newInPeriod} first seen this period` : ""}.</p>}
    {s.openByTask.length ? <>
      <h3>By area</h3>
      <ul className="activity-areas report-area-bars">{s.openByTask.map((t) => <li key={t.taskId}>
        <span>{t.label}</span>
        <span className="activity-area-bar"><span style={{ width: `${s.openIssues ? (t.open / s.openIssues) * 100 : 0}%` }} /></span>
        <strong>{t.open}<span className="visually-hidden"> open {t.open === 1 ? "issue" : "issues"}</span></strong>
      </li>)}</ul>
    </> : null}
    {TIERS.map((tier) => {
      const list = open.filter((i) => i.tier === tier);
      return list.length ? <section key={tier} className="report-section" aria-labelledby={`tier-${tier}`}>
        <h3 id={`tier-${tier}`}>{TIER_TEXT[tier].title} <span className="report-help">({list.length}). {TIER_TEXT[tier].blurb}</span></h3>
        <IssueList issues={list} />
      </section> : null;
    })}
    {resolved.length ? <details className="studio-nested report-resolved"><summary>{plural(resolved.length, "resolved issue")}</summary>
      {resolved.map((issue) => <Issue key={`${issue.taskId}-${issue.findingType}-${issue.entityUrl ?? ""}`} issue={issue} />)}
    </details> : null}
  </section>;
}
