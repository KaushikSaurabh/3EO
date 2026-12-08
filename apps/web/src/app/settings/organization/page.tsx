import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchOrganizationView } from "@/lib/organization-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization } from "@/lib/auth-data";

export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  if (!canManageOrganization(tenant.role)) return <div className="findings-page content-workspace">
    <header className="findings-heading"><div className="finding-tenant">{tenant.name}</div><h1>Organization</h1></header>
    <section className="findings-empty"><h2>Only owners and admins can see this</h2><p>Your role in this organization does not include viewing its settings.</p></section>
  </div>;
  const view = await fetchOrganizationView(db, tenant.id);

  return <div className="findings-page content-workspace">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Organization</h1>
      <p>The organization that owns this brand and the brands it contains. This page is read-only. Creating organizations and moving brands arrives with sign-in.</p>
    </header>
    {view.organization ? <>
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
            <thead><tr><th scope="col">Brand</th><th scope="col">Viewing</th></tr></thead>
            <tbody>{view.brands.map(brand => <tr key={brand.id}><td>{brand.name}</td><td>{brand.id === tenant.id ? "This brand" : ""}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </> : <section className="findings-empty">
      <h2>This brand is not in an organization yet</h2>
      <p>An organization groups brands and the people who can work on them. None has been created for {tenant.name}, so every page currently shows this single brand.</p>
    </section>}
  </div>;
}
