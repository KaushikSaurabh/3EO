import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "3EO | Operations",
  description: "SEO/AEO/GEO Operations Backend",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen flex bg-background text-foreground`}
      >
        <aside className="w-64 border-r border-border min-h-screen bg-muted/40 p-4">
          <div className="font-bold text-xl mb-8 tracking-tight">3EO</div>
          <nav className="flex flex-col gap-2">
            <Link href="/" className="hover:bg-accent hover:text-accent-foreground px-3 py-2 rounded-md font-medium text-sm transition-colors">Overview</Link>
            <Link href="/seo" className="hover:bg-accent hover:text-accent-foreground px-3 py-2 rounded-md font-medium text-sm transition-colors">SEO</Link>
            <Link href="/aeo" className="hover:bg-accent hover:text-accent-foreground px-3 py-2 rounded-md font-medium text-sm transition-colors">AEO</Link>
            <Link href="/geo" className="hover:bg-accent hover:text-accent-foreground px-3 py-2 rounded-md font-medium text-sm transition-colors">GEO</Link>
            <Link href="/reports" className="hover:bg-accent hover:text-accent-foreground px-3 py-2 rounded-md font-medium text-sm transition-colors">Reports</Link>
          </nav>
        </aside>
        <main className="flex-1 min-w-0">
          {children}
        </main>
      </body>
    </html>
  );
}
