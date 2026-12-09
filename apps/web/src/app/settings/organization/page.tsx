import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchOrganizationView } from "@/lib/organization-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization } from "@/lib/auth-data";
import { BRAND_NOTICE, isBrandResult } from "@/lib/brand-admin";
import { createBrandAction, deleteBrandAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  if (!canManageOrganization(tenant.role)) return <div className="findings-page content-workspace">
    <header className="findings-heading"><div className="finding-tenant">{tenant.name}</div><h1>Organization</h1></header>
    <section className="findings-empty"><h2>Only owners and admins can see this</h2><p>Your role in this organization does not include viewing its settings.</p></section>
  </div>;
  const view = await fetchOrganizationView(db, tenant.id);
  const result = ((await searchParams) ?? {}).brand;
  const notice = isBrandResult(result) ? BRAND_NOTICE[result] : null;

  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Organization</h1>
      <p>The organization that owns this brand, and the brands it contains.</p>
    </header>
    {notice ? <p role={notice.ok ? "status" : "alert"} className={`people-notice ${notice.ok ? "people-notice-ok" : "people-notice-bad"}`}>{notice.text}</p> : null}
    {view.organization ? <>
      <section className="activity-panel">
        <h2>Add a brand</h2>
        <form action={createBrandAction} className="people-form">
          <label>Brand name<input type="text" name="name" required minLength={2} maxLength={80} autoComplete="off" /></label>
          <label>Website address<input type="text" name="site" required maxLength={200} placeholder="https://example.com" autoComplete="off" inputMode="url" /></label>
          <button type="submit" className="findings-button">Add brand</button>
        </form>
        <p className="activity-note">A new brand starts with nothing running. Owners and admins can open it from the brand menu at the top of the page.</p>
      </section>
      <section className="finding-section">
        <h2>Identity</h2>
        <dl className="finding-details">
          <div><dt>Organization</dt><dd>{view.organization.name}</dd></div>
          <div><dt>Created</dt><dd><time dateTime={new Date(view.organization.createdAt).toISOString()}>{timestamp(view.organization.createdAt)}</time></dd></div>
          <div><dt>Brands</dt><dd>{view.brands.length}</dd></div>
        </dl>
      </section>
      <section className="finding-section">
        <h2>Brands in this organization</h2>
        <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Brands in this organization">
          <table className="findings-table">
            <thead><tr><th scope="col">Brand</th><th scope="col">Viewing</th>{tenant.role === "owner" ? <th scope="col">Manage</th> : null}</tr></thead>
            <tbody>{view.brands.map(brand => <tr key={brand.id}>
              <td>{brand.name}</td><td>{brand.id === tenant.id ? "This brand" : ""}</td>
              {tenant.role === "owner" ? <td>{brand.id === tenant.id ? <span className="finding-muted">Open another brand to delete this one</span> : <details className="people-change">
                <summary>Delete<span className="visually-hidden"> {brand.name}</span></summary>
                <form action={deleteBrandAction} className="people-form">
                  <input type="hidden" name="brand" value={brand.id} />
                  <p className="activity-note">Only a brand that has never run a check can be deleted. This cannot be undone.</p>
                  <button type="submit" className="findings-button">Delete {brand.name}</button>
                </form>
              </details>}</td> : null}
            </tr>)}</tbody>
          </table>
        </div>
      </section>
    </> : <section className="findings-empty">
      <h2>This brand is not in an organization yet</h2>
      <p>An organization groups brands and the people who can work on them. None has been created for {tenant.name}, so every page shows this one brand.</p>
    </section>}
  </div>;
}
