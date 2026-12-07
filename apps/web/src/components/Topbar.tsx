import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { getCurrentUser } from "@/lib/auth";
import { TopbarSection } from "@/components/TopbarSection";

// Adapted from signal/index.html's real <header class="topbar">: logo + brand breadcrumb +
// current section, plus who is signed in and a sign-out button (real now that sign-in exists).
// Still drops Signal's search trigger and demo label: no search index behind them.
export async function Topbar() {
  const [tenant, user] = await Promise.all([fetchPilotTenant(db), getCurrentUser(db)]);
  return (
    <header className="topbar">
      <div className="topbar-breadcrumbs">
        <span className="topbar-logo">3EO</span>
        {tenant ? <span className="topbar-tenant">{tenant.name}</span> : null}
        <span className="topbar-slash">/</span>
        <TopbarSection />
      </div>
      {user ? <form action="/auth/signout" method="post" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, fontSize: 12 }}>
        <span className="finding-muted">{user.email}</span>
        <button type="submit" className="findings-button">Sign out</button>
      </form> : null}
    </header>
  );
}
