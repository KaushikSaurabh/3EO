import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@3eo/db"],
  webpack: (config, { isServer }) => {
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"],
      ".cjs": [".cts", ".cjs"],
    };
    if (isServer) {
        config.externals = [...(config.externals || []), "@3eo/db/dev-db", "embedded-postgres"];
    }
    return config;
  },
};

export default nextConfig;
