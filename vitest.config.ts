import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // ponytail: tsc -b now emits dist/*.test.js next to src/*.test.ts; without this,
    // vitest discovers and runs both copies of every suite (double test count, and
    // DB-backed suites collide on the same hardcoded embedded-postgres port/dir).
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
