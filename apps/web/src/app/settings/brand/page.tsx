import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchBrandSettings, type ConfigRow } from "@/lib/brand-settings-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization } from "@/lib/auth-data";
import { SETUP_ERROR, buildSetupDraft, fetchSavedSetup, fetchSuggestion, isSetupErrorCode, type SetupErrorCode } from "@/lib/brand-setup";
import { BrandSetupForm } from "@/components/BrandSetupForm";
import { SourceSuggestions } from "@/components/SourceSuggestions";
import { SOURCE_NOTICE, fetchSourceSuggestions, isDecisionResult } from "@/lib/source-suggestions";
import { checkFor } from "@/lib/activity-data";
import { SETUP_NOTICE, isSetupResult } from "@/lib/brand-admin";
import { serviceAccountEmail } from "@/lib/service-account";
import { saveConnectionsAction, startChecksAction, pauseBrandAction } from "./actions";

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
  const outcome = one(query.setup) === "saved" ? { ok: true, text: "Setup saved. Checks that were waiting on these settings run at their next scheduled time." }
    : one(query.setup) === "forbidden" ? { ok: false, text: "Your role cannot change the brand setup." }
    : one(query.setup) === "invalid" ? { ok: false, text: isSetupErrorCode(one(query.code)) ? SETUP_ERROR[one(query.code) as SetupErrorCode] : "That setup is not valid." }
    : null;
  const sourceOutcome = isDecisionResult(one(query.sources)) ? SOURCE_NOTICE[one(query.sources) as keyof typeof SOURCE_NOTICE] : null;
  const brandResult = one(query.brand);
  const brandNotice = isSetupResult(brandResult) ? SETUP_NOTICE[brandResult] : null;
  const manager = canManageOrganization(tenant.role);
  const setting = (provider: string, type: string) => brand.config.find((item) => item.provider === provider && item.type === type)?.value ?? "";
  const paused = brand.pausedAt != null && new Date(brand.pausedAt).getTime() <= Date.now();
  const running = brand.scheduledTasks.length > 0;
  const readerEmail = manager ? serviceAccountEmail() : null;

  // A task cannot start while a setting it requires (non-optional) is missing.
  const config = brand.config;
  const absent = (item: ConfigRow) => !item.value;
  const missing = new Set(config.filter(item => !item.optional && !item.soft && absent(item)).map(item => `${item.provider}/${item.type}`));
  const group = (pick: (item: ConfigRow) => boolean) => {
    const map = new Map<string, string[]>();
    // Keyed by the check's own name, so two internal jobs behind one page show as one line.
    for (const item of config) if (pick(item) && absent(item)) for (const task of item.usedBy) {
      const name = checkFor(task).label;
      map.set(name, Array.from(new Set([...(map.get(name) ?? []), item.label])));
    }
    return Array.from(map).sort(([a], [b]) => a.localeCompare(b));
  };
  const blocked = group(item => !item.optional && !item.soft);
  const reduced = group(item => !!item.soft);
  const configuredCount = brand.config.filter(item => item.value).length;
  const checksUsing = (item: ConfigRow) => new Set(item.usedBy.map((task) => checkFor(task).label)).size;
  const cadence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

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
        <p className="drafting-rail-note">{missing.size === 0 ? "Every required setting is in place." : `${missing.size} required ${missing.size === 1 ? "setting is" : "settings are"} missing.`}</p>
        <h2>Checks that cannot run</h2>
        {blocked.length === 0 ? <p className="monitor-rail-empty">No check is waiting on a missing setting.</p> : <ul className="monitor-severity-list">
          {blocked.map(([task, labels]) => <li key={task}>
            <span>{task}<br /><span className="finding-muted">needs {labels.join(", ").toLowerCase()}</span></span>
          </li>)}
        </ul>}
        {reduced.length ? <>
          <h2>Running with reduced scope</h2>
          <ul className="monitor-severity-list">
            {reduced.map(([task, labels]) => <li key={task}>
              <span>{task}<br /><span className="finding-muted">no {labels.join(", ").toLowerCase()}</span></span>
            </li>)}
          </ul>
        </> : null}
      </aside>
      <div>
        {brandNotice ? <p role={brandNotice.ok ? "status" : "alert"} className={`people-notice ${brandNotice.ok ? "people-notice-ok" : "people-notice-bad"}`}>{brandNotice.text}</p> : null}
        {manager ? <>
          <section className="activity-panel">
            <h2>Checks</h2>
            <div className="overview-allowance">
              <div><strong>{paused ? "Paused" : running ? `${brand.scheduledTasks.length} running` : "Not started"}</strong><span>{paused ? `Since ${timestamp(brand.pausedAt!)}. Everything collected so far is kept.` : running ? "On a schedule. Pausing stops them and keeps everything collected." : "Nothing runs for this brand until its checks are started."}</span></div>
              {paused
                ? <form action={pauseBrandAction}><input type="hidden" name="paused" value="no" /><button type="submit" className="findings-button">Resume this brand</button></form>
                : running
                ? <form action={pauseBrandAction}><input type="hidden" name="paused" value="yes" /><button type="submit" className="findings-button overview-button-quiet">Pause this brand</button></form>
                : <form action={startChecksAction}><button type="submit" className="findings-button">Start checks</button></form>}
            </div>
          </section>
          <section className="activity-panel">
            <h2>Connections</h2>
            <form action={saveConnectionsAction} className="people-form brand-connections">
              <label>Website address<input type="text" name="site" required maxLength={200} defaultValue={setting("site", "base_url")} placeholder="https://example.com" autoComplete="off" /></label>
              <label>Sitemap address (optional)<input type="text" name="sitemap" maxLength={300} defaultValue={setting("site", "sitemap_url")} placeholder="https://example.com/sitemap.xml" autoComplete="off" /></label>
              <label>Search Console property<input type="text" name="searchConsole" maxLength={220} defaultValue={setting("gsc", "site_url")} placeholder="sc-domain:example.com" autoComplete="off" /></label>
              <label>GA4 property ID<input type="text" name="ga4" maxLength={40} defaultValue={setting("ga4", "property_id")} placeholder="123456789" autoComplete="off" inputMode="numeric" /></label>
              <button type="submit" className="findings-button">Save connections</button>
            </form>
            <p className="activity-note">{readerEmail
              ? <>Google figures need read access for <strong className="brand-reader">{readerEmail}</strong>. In Search Console, add it as a user of the property. In Google Analytics, add it as a Viewer of the property.</>
              : "Google figures need read access to the Search Console and Google Analytics properties."} A check that needs a connection waits until it is saved.</p>
          </section>
        </> : null}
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
              <thead><tr><th scope="col">Setting</th><th scope="col">Value</th><th scope="col">Status</th><th scope="col">Needed by</th></tr></thead>
              <tbody>{brand.config.map(item => <tr key={`${item.provider}/${item.type}`}>
                <td>{item.label}{item.optional ? <span className="finding-muted"> (optional)</span> : null}</td>
                <td style={{ maxWidth: 320, overflowWrap: "anywhere" }}>{item.value ?? <span className="finding-muted">Not set</span>}</td>
                <td>{item.value ? (item.verifiedAt ? `Verified ${timestamp(item.verifiedAt)}` : "Saved") : item.optional ? "Not set" : item.soft ? "Not set, reduced scope" : "Missing"}</td>
                <td>{checksUsing(item)} {checksUsing(item) === 1 ? "check" : "checks"}</td>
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
            <div><dt>Scheduled checks</dt><dd>{brand.scheduledTasks.length} checks on a schedule</dd></div>
            <div><dt>Drafted content</dt><dd>Always held for human approval. Nothing is published automatically.</dd></div>
            <div><dt>Paid research</dt><dd>{brand.tierCEnabled ? "Enabled" : "Off"}. {brand.tierCRunsThisMonth} of {brand.tierCMonthlyTaskRuns} runs used this month. When this is off or the allowance is used up, these checks pause and resume next month.</dd></div>
          </dl>
          {brand.scheduledTasks.length ? <details className="finding-nested" style={{ marginTop: 16 }}><summary>Show all {brand.scheduledTasks.length} schedules</summary><div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Schedules" style={{ marginTop: 12 }}>
            <table className="findings-table">
              <thead><tr><th scope="col">Check</th><th scope="col">How often</th><th scope="col">Last run</th><th scope="col">Next run</th></tr></thead>
              <tbody>{brand.scheduledTasks.map(row => <tr key={row.task_id}>
                <td>{checkFor(row.task_id).label}</td><td>{cadence(row.cadence)}</td>
                <td className="finding-date">{timestamp(row.last_run_at)}</td><td className="finding-date">{timestamp(row.next_run_at)}</td>
              </tr>)}</tbody>
            </table>
          </div></details> : null}
        </section>
      </div>
    </div>
  </div>;
}
