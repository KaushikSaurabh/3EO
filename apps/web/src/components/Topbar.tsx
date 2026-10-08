import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { TopbarSection } from "@/components/TopbarSection";

// Adapted from signal/index.html's real <header class="topbar"> structure:
// logo + tenant breadcrumb + current section name. Deliberately drops
// Signal's "Find anything" search trigger, demo label and avatar - none
// have a real feature behind them in this app (no search index, no auth/
// user identity), and this project's standing rule is to never render
// chrome that implies a capability that doesn't exist.
export async function Topbar() {
  const tenant = await fetchPilotTenant(db);
  return (
    <header className="topbar">
      <div className="topbar-breadcrumbs">
        <span className="topbar-logo">3EO</span>
        {tenant ? <span className="topbar-tenant">{tenant.name}</span> : null}
        <span className="topbar-slash">/</span>
        <TopbarSection />
      </div>
    </header>
  );
}
