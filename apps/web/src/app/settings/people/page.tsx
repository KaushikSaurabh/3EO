import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchOrganizationView, ROLE_ACCESS } from "@/lib/organization-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization } from "@/lib/auth-data";

export const dynamic = "force-dynamic";

const roleLabel = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

export default async function PeopleSettingsPage() {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  // Member and invitee emails are only for owners and admins. Checked before any org query runs.
  if (!canManageOrganization(tenant.role)) return <div className="findings-page content-workspace">
    <header className="findings-heading"><div className="finding-tenant">{tenant.name}</div><h1>People and access</h1></header>
    <section className="findings-empty"><h2>Only owners and admins can see this</h2><p>Your role in this organization does not include viewing its members.</p></section>
  </div>;
  const view = await fetchOrganizationView(db, tenant.id);

  return <div className="findings-page activity-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>People and access</h1>
      <p>Who belongs to the organization, what role each person has and which brands they can reach.</p>
    </header>

    <section className="activity-tiles" aria-label="People in numbers">
      <div className="activity-tile"><div className="activity-tile-label">Members</div><div className="activity-tile-value">{view.members.length}</div><div className="activity-tile-meta">{view.organization ? `In ${view.organization.name}` : "No organization yet"}</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Owners and admins</div><div className="activity-tile-value">{view.members.filter((m) => m.role === "owner" || m.role === "admin").length}</div><div className="activity-tile-meta">Can manage people and settings</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Editors and viewers</div><div className="activity-tile-value">{view.members.filter((m) => m.role === "editor" || m.role === "viewer").length}</div><div className="activity-tile-meta">Work on the brands assigned to them</div></div>
      <div className="activity-tile"><div className="activity-tile-label">Pending invitations</div><div className="activity-tile-value">{view.invites.filter((i) => !i.expired).length}</div><div className="activity-tile-meta">{view.invites.some((i) => i.expired) ? `${view.invites.filter((i) => i.expired).length} expired` : "Waiting to be accepted"}</div></div>
    </section>

    <section className="finding-section">
      <h2>Members</h2>
      {view.members.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Members">
        <table className="findings-table">
          <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Brands</th></tr></thead>
          <tbody>{view.members.map(member => <tr key={member.id}>
            <td>{member.name ?? member.email}{member.name ? <><br /><span className="finding-muted">{member.email}</span></> : null}</td>
            <td>{roleLabel(member.role)}</td>
            <td>{member.brandNames === "all" ? "All brands" : member.brandNames.length ? member.brandNames.join(", ") : <span className="finding-muted">No brands assigned</span>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <section className="findings-empty">
        <h2>{view.organization ? "No members yet" : "No organization, so no members"}</h2>
        <p>{view.organization ? `${view.organization.name} has no members yet.` : `${tenant.name} is not in an organization, so there is nobody to list.`}</p>
      </section>}
    </section>

    {view.invites.length ? <section className="finding-section">
      <h2>Pending invitations</h2>
      <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Pending invitations">
        <table className="findings-table">
          <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Invited by</th><th scope="col">Expires</th></tr></thead>
          <tbody>{view.invites.map(invite => <tr key={invite.id}>
            <td>{invite.email}</td><td>{roleLabel(invite.role)}</td><td>{invite.invitedBy}</td>
            <td className="finding-date">{invite.expired ? "Expired " : ""}<time dateTime={new Date(invite.expiresAt).toISOString()}>{timestamp(invite.expiresAt)}</time></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section> : null}

    <section className="finding-section">
      <h2>What each role can do</h2>
      <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="What each role can do" style={{ marginTop: 12 }}>
        <table className="findings-table">
          <thead><tr><th scope="col">Role</th><th scope="col">Reaches</th><th scope="col">Can</th></tr></thead>
          <tbody>{ROLE_ACCESS.map(row => <tr key={row.role}><td>{roleLabel(row.role)}</td><td>{row.reach}</td><td>{row.can}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  </div>;
}
