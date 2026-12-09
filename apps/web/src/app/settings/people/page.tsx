import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchOrganizationView, ROLE_ACCESS } from "@/lib/organization-data";
import { timestamp } from "@/lib/finding-presentation";
import { canManageOrganization, type OrgRole } from "@/lib/auth-data";
import { getCurrentUser } from "@/lib/auth";
import { PEOPLE_NOTICE, isPeopleResult } from "@/lib/people-admin";
import { addMemberAction, changeMemberAction } from "./actions";

export const dynamic = "force-dynamic";

const roleLabel = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

// Role and brand choices, shared by the add form and each person's change form.
function Access({ roles, brands, role, brandIds }: { roles: OrgRole[]; brands: Array<{ id: string; name: string }>; role: OrgRole; brandIds: string[] }) {
  return <>
    <label>Role<select name="role" defaultValue={role}>{roles.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></label>
    <fieldset className="people-brands">
      <legend>Brands, for editors and viewers</legend>
      {brands.map((b) => <label key={b.id}><input type="checkbox" name="brand" value={b.id} defaultChecked={brandIds.includes(b.id) || brands.length === 1} /> {b.name}</label>)}
    </fieldset>
  </>;
}

export default async function PeopleSettingsPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;
  // Member and invitee emails are only for owners and admins. Checked before any org query runs.
  if (!canManageOrganization(tenant.role)) return <div className="findings-page content-workspace">
    <header className="findings-heading"><div className="finding-tenant">{tenant.name}</div><h1>People and access</h1></header>
    <section className="findings-empty"><h2>Only owners and admins can see this</h2><p>Your role in this organization does not include viewing its members.</p></section>
  </div>;
  const view = await fetchOrganizationView(db, tenant.id);
  const me = await getCurrentUser(db);
  const result = ((await searchParams) ?? {}).people;
  const notice = isPeopleResult(result) ? PEOPLE_NOTICE[result] : null;
  // Only an owner can give the owner role, and only an owner can change an owner.
  const roles: OrgRole[] = tenant.role === "owner" ? ["owner", "admin", "editor", "viewer"] : ["admin", "editor", "viewer"];
  const canChange = (member: { userId: string; role: OrgRole }) => member.userId !== me?.id && (member.role !== "owner" || tenant.role === "owner");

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

    {notice ? <p role={notice.ok ? "status" : "alert"} className={`people-notice ${notice.ok ? "people-notice-ok" : "people-notice-bad"}`}>{notice.text}</p> : null}

    {view.organization ? <section className="activity-panel">
      <h2>Add a person</h2>
      <form action={addMemberAction} className="people-form">
        <label>Email<input type="email" name="email" required maxLength={254} autoComplete="off" /></label>
        <label>Name (optional)<input type="text" name="name" maxLength={120} autoComplete="off" /></label>
        <Access roles={roles} brands={view.brands} role="viewer" brandIds={[]} />
        <button type="submit" className="findings-button">Add person</button>
      </form>
      <p className="activity-note">They sign in from the sign-in page with this email address. Owners and admins reach every brand; editors and viewers reach only the brands ticked.</p>
    </section> : null}

    <section className="finding-section">
      <h2>Members</h2>
      {view.members.length ? <div className="findings-table-wrap" tabIndex={0} role="region" aria-label="Members">
        <table className="findings-table">
          <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Brands</th><th scope="col">Manage</th></tr></thead>
          <tbody>{view.members.map(member => <tr key={member.id}>
            <td>{member.name ?? member.email}{member.name ? <><br /><span className="finding-muted">{member.email}</span></> : null}</td>
            <td>{roleLabel(member.role)}</td>
            <td>{member.brandNames === "all" ? "All brands" : member.brandNames.length ? member.brandNames.join(", ") : <span className="finding-muted">No brands assigned</span>}</td>
            <td>{member.userId === me?.id ? <span className="finding-muted">You</span> : canChange(member) ? <details className="people-change">
              <summary>Change<span className="visually-hidden"> {member.name ?? member.email}</span></summary>
              <form action={changeMemberAction} className="people-form">
                <input type="hidden" name="member" value={member.id} />
                <Access roles={roles} brands={view.brands} role={member.role} brandIds={member.brandIds} />
                <button type="submit" name="intent" value="save" className="findings-button">Save</button>
                <button type="submit" name="intent" value="remove" className="findings-button overview-button-quiet">Remove from organization</button>
              </form>
            </details> : <span className="finding-muted">Owner only</span>}</td>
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
