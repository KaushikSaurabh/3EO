import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "3EO",
  description: "SEO / AEO / GEO ops-automation dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div style={{ display: "flex" }}>
          <Sidebar />
          <main style={{ flex: 1, minWidth: 0, padding: "32px 40px" }}>{children}</main>
        </div>
      </body>
    </html>
  );
}
