import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    name: "web-ui",
    // UI tests use a separate suffix so the monorepo's backend test config
    // does not discover TSX suites that require the Next app's alias setup.
    include: ["src/**/*.test.ts", "src/**/*.ui-test.tsx"],
    // Real-Postgres suites run under the root config's serialized "integration" project.
    exclude: ["**/node_modules/**", "src/**/*.integration.test.ts"],
    setupFiles: ["./vitest.ui.setup.ts"],
    environment: "node",
    maxWorkers: 1,
    fileParallelism: false,
  },
});
