import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchBrandSettings, type ConfigRow } from "@/lib/brand-settings-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization } from "@/lib/auth-data";
import { SETUP_ERROR, buildSetupDraft, fetchSavedSetup, fetchSuggestion, isSetupErrorCode, type SetupErrorCode } from "@/lib/brand-setup";
import { BrandSetupForm } from "@/components/BrandSetupForm";
import { SourceSuggestions } from "@/components/SourceSuggestions";
import { SOURCE_NOTICE, fetchSourceSuggestions, isDecisionResult } from "@/lib/source-suggestions";

export const dynamic = "force-dynamic";

export default async function BrandSettingsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  const brand = await fetchBrandSettings(db, tenant.id);
  if (!brand) return <div><h1>Brand not found</h1><p className="finding-muted">This brand no longer exists.</p></div>;

  // Owners and admins can review and save the setup; everyone else sees the read-only view.
  const draft = canManageOrganization(tenant.role) ? buildSetupDraft(await fetchSavedSetup(db, tenant.id), await fetchSuggestion(db, tenant.id)) : null;
  const sourceSuggestions = canManageOrganization(tenant.role) ? await fetchSourceSuggestions(db, tenant.id) : [];
  const query = (await searchParams) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const outcome = one(query.setup) === "saved" ? { ok: true, text: "Setup saved. Tasks that were waiting on these settings can run at their next scheduled tick." }
    : one(query.setup) === "forbidden" ? { ok: false, text: "Your role cannot change the brand setup." }
    : one(query.setup) === "invalid" ? { ok: false, text: isSetupErrorCode(one(query.code)) ? SETUP_ERROR[one(query.code) as SetupErrorCode] : "That setup is not valid." }
    : null;
  const sourceOutcome = isDecisionResult(one(query.sources)) ? SOURCE_NOTICE[one(query.sources) as keyof typeof SOURCE_NOTICE] : null;

  // A task cannot start while a setting it requires (non-optional) is missing.
  const config = brand.config;
  const absent = (item: ConfigRow) => !item.value;
  const missing = new Set(config.filter(item => !item.optional && !item.soft && absent(item)).map(item => `${item.provider}/${item.type}`));
  const group = (pick: (item: ConfigRow) => boolean) => {
    const map = new Map<string, string[]>();
    for (const item of config) if (pick(item) && absent(item)) for (const task of item.usedBy) map.set(task, [...(map.get(task) ?? []), item.label]);
    return Array.from(map).sort(([a], [b]) => a.localeCompare(b));
  };
  const blocked = group(item => !item.optional && !item.soft);
  const reduced = group(item => !!item.soft);
  const configuredCount = brand.config.filter(item => item.value).length;
  const writingSpend = brand.spendThisMonth.filter((row) => row.source === "llm").reduce((sum, row) => sum + Number(row.usd), 0);

  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{brand.name}</div>
      <h1>Brand settings</h1>
      <p>How this brand is set up: its identity, the sources and settings the checks depend on, and its automation limits. Owners and admins can review and save the setup below. Everything else on this page is read-only.</p>
    </header>
    <div className="drafting-shape">
      <aside className="drafting-rail">
        <span className="drafting-rail-eyebrow">Settings in place</span>
        <div className="drafting-rail-stat">{configuredCount}/{brand.config.length}</div>
        <p className="drafting-rail-note">{missing.size === 0 ? "Every required setting is in place." : `${missing.size} required ${missing.size === 1 ? "setting is" : "settings are"} missing.`} Stored is not the same as verified: no connection check has been recorded.</p>
        <h2>Tasks that cannot run</h2>
        {blocked.length === 0 ? <p className="monitor-rail-empty">No task is waiting on a missing setting.</p> : <ul className="monitor-severity-list">
          {blocked.map(([task, labels]) => <li key={task}>
            <span><code>{task}</code><br /><span className="finding-muted">needs {labels.join(", ").toLowerCase()}</span></span>
          </li>)}
        </ul>}
        {reduced.length ? <>
          <h2>Running with reduced scope</h2>
          <ul className="monitor-severity-list">
            {reduced.map(([task, labels]) => <li key={task}>
              <span><code>{task}</code><br /><span className="finding-muted">no {labels.join(", ").toLowerCase()}</span></span>
            </li>)}
          </ul>
        </> : null}
      </aside>
      <div>
        <section className="finding-section">
          <h2>Identity</h2>
          <dl className="finding-details">
            <div><dt>Brand</dt><dd>{brand.name}</dd></div>
            <div><dt>Organization</dt><dd>{brand.organizationName ?? <span className="finding-muted">Not assigned to an organization</span>}</dd></div>
            <div><dt>Reporting timezone</dt><dd>{brand.reportingTimezone}</dd></div>
            <div><dt>Search locale</dt><dd>Location code {brand.locationCode}, language {brand.languageCode}</dd></div>
          </dl>
        </section>
        <section className="finding-section">
          <h2>Sources and settings</h2>
          <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Sources and settings">
            <table className="findings-table">
              <thead><tr><th scope="col">Setting</th><th scope="col">Stored value</th><th scope="col">Status</th><th scope="col">Needed by</th></tr></thead>
              <tbody>{brand.config.map(item => <tr key={`${item.provider}/${item.type}`}>
                <td>{item.label}{item.optional ? <span className="finding-muted"> (optional)</span> : null}<br /><code>{item.provider}/{item.type}</code></td>
                <td style={{ maxWidth: 320, overflowWrap: "anywhere" }}>{item.value ?? <span className="finding-muted">Not set</span>}</td>
                <td>{item.value ? (item.verifiedAt ? `Verified ${timestamp(item.verifiedAt)}` : "Stored, not verified") : item.optional ? "Not set" : item.soft ? "Not set, reduced scope" : "Missing"}</td>
                <td title={item.usedBy.join(", ")}>{item.usedBy.length} {item.usedBy.length === 1 ? "task" : "tasks"}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
        {sourceSuggestions.length > 0 || sourceOutcome ? <section className="finding-section">
          <h2>Suggested source sites</h2>
          <SourceSuggestions suggestions={sourceSuggestions} outcome={sourceOutcome} />
        </section> : null}
        {draft ? <section className="finding-section">
          <h2>Review suggested setup</h2>
          <BrandSetupForm draft={draft} outcome={outcome} />
        </section> : null}
        <section className="finding-section">
          <h2>Automation and limits</h2>
          <dl className="finding-details">
            <div><dt>Scheduled checks</dt><dd>{brand.scheduledTasks.length} tasks on a schedule</dd></div>
            <div><dt>Drafted content</dt><dd>Always held for human approval. Nothing is published automatically.</dd></div>
            <div><dt>Paid research</dt><dd>{brand.tierCEnabled ? "Enabled" : "Off"}. {brand.tierCRunsThisMonth} of {brand.tierCMonthlyTaskRuns} paid task runs used this month. Paid tasks do not start when this is off or the allowance is used up, and resume next month. A task that is blocked shows as a finding.</dd></div>
            <div><dt>AI writing</dt><dd>Spent this month ${writingSpend.toFixed(2)}. No budget is set for writing.</dd></div>
          </dl>
          {brand.scheduledTasks.length ? <details className="finding-nested" style={{ marginTop: 16 }}><summary>Show all {brand.scheduledTasks.length} task schedules</summary><div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Task schedules" style={{ marginTop: 12 }}>
            <table className="findings-table">
              <thead><tr><th scope="col">Task</th><th scope="col">Cadence</th><th scope="col">Last run</th><th scope="col">Next run</th></tr></thead>
              <tbody>{brand.scheduledTasks.map(row => <tr key={row.task_id}>
                <td><code>{row.task_id}</code></td><td>{row.cadence}</td>
                <td className="finding-date">{timestamp(row.last_run_at)}</td><td className="finding-date">{timestamp(row.next_run_at)}</td>
              </tr>)}</tbody>
            </table>
          </div></details> : null}
        </section>
      </div>
    </div>
  </div>;
}
