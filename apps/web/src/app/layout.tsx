import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "3EO",
  description: "SEO / AEO / GEO ops-automation dashboard",
};

// Topbar queries the DB for the pilot tenant on every request - without
// this, Next tries to statically prerender /_not-found (which has no
// page-level dynamic export of its own) through the real root layout at
// build time, with no DB reachable then. Same root cause as the original
// Overview page fix.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Signed out (or signed in but not registered): render the bare page only, with no sidebar or
  // brand data. The proxy already limits these visitors to /login and /auth; this keeps the
  // shell (and its brand queries) from ever rendering for them.
  const user = await getCurrentUser(db);
  return (
    <html lang="en">
      <body>
        {user ? (
          <div className="app-shell">
            <Sidebar />
            <div className="app-content">
              <Topbar />
              <main className="app-main">{children}</main>
            </div>
          </div>
        ) : (
          <main className="app-main" style={{ maxWidth: 480, margin: "12vh auto", padding: "0 24px" }}>{children}</main>
        )}
      </body>
    </html>
  );
}
