import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @3eo/db ships TS source directly (package.json "main": "src/index.ts"),
  // no prebuilt dist consumed here - Next's bundler needs to transpile it
  // itself, same as any other workspace package shipped as source.
  transpilePackages: ["@3eo/db", "@3eo/tasks"],
  // This repo already has canonical root-level AGENTS.md/CLAUDE.md -
  // Next.js 16's auto-generated per-app versions are redundant noise, not
  // harmful (they're scoped to apps/web, never touched the real root
  // files), but disabled so they don't keep reappearing on every dev run.
  agentRules: false,
  // The app uses no next/image. Turning optimization off removes the /_next/image
  // endpoint (an unauthenticated attack surface with past memory-safety advisories).
  images: { unoptimized: true },
  // Don't advertise the framework, and send the standard browser hardening headers on every response.
  // No script CSP on purpose: Next's inline scripts need per-request nonces, and a wrong CSP breaks the app.
  // frame-ancestors alone is safe: it only stops other sites from framing these pages (clickjacking).
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          // Browsers ignore this over plain http (local dev); it applies once the app is served over HTTPS.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
  // @3eo/db's own source uses NodeNext-style ".js" specifiers for sibling
  // .ts files (e.g. `export * from "./types.js"`) - correct for its
  // primary consumers (tsx, vitest, tsc's own Node16/NodeNext resolution),
  // but webpack resolves ".js" literally and never finds the real .ts file
  // without this alias. Only needed for this transpiled external package;
  // apps/web's own source has no .js-suffixed imports.
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;
