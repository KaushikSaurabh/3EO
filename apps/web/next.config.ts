import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @3eo/db ships TS source directly (package.json "main": "src/index.ts"),
  // no prebuilt dist consumed here - Next's bundler needs to transpile it
  // itself, same as any other workspace package shipped as source.
  transpilePackages: ["@3eo/db"],
  // This repo already has canonical root-level AGENTS.md/CLAUDE.md -
  // Next.js 16's auto-generated per-app versions are redundant noise, not
  // harmful (they're scoped to apps/web, never touched the real root
  // files), but disabled so they don't keep reappearing on every dev run.
  agentRules: false,
  // The app uses no next/image. Turning optimization off removes the /_next/image
  // endpoint (an unauthenticated attack surface with past memory-safety advisories).
  images: { unoptimized: true },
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
