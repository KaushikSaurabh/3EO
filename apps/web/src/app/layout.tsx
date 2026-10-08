import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell">
          <Sidebar />
          <div className="app-content">
            <Topbar />
            <main className="app-main">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
