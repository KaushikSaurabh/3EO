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
  title: "3EO",
  description: "3EO Headless Operations",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen bg-gray-50 flex flex-col`}
      >
        <header className="bg-white border-b px-6 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-6">
            <span className="font-bold text-xl tracking-tight">3EO</span>
            <nav className="hidden md:flex space-x-4">
              <Link href="/" className="text-gray-600 hover:text-black text-sm font-medium">Overview</Link>
              <Link href="/seo" className="text-gray-600 hover:text-black text-sm font-medium">SEO</Link>
              <Link href="/aeo" className="text-gray-600 hover:text-black text-sm font-medium">AEO</Link>
              <Link href="/geo" className="text-gray-600 hover:text-black text-sm font-medium">GEO</Link>
              <Link href="/reports" className="text-gray-600 hover:text-black text-sm font-medium">Reports</Link>
            </nav>
          </div>
          <div>
            <span className="text-sm font-medium text-gray-500 bg-gray-100 px-3 py-1 rounded-full">Demo Tenant</span>
          </div>
        </header>
        <main className="flex-1 p-6 md:p-8">
          {children}
        </main>
      </body>
    </html>
  );
}
