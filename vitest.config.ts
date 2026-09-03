import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // ponytail: tsc -b now emits dist/*.test.js next to src/*.test.ts; without this,
    // vitest discovers and runs both copies of every suite (double test count, and
    // DB-backed suites collide on the same hardcoded embedded-postgres port/dir).
    exclude: ["**/node_modules/**", "**/dist/**"],
    // ponytail: capping worker concurrency globally (maxThreads) bounded but didn't
    // eliminate embedded-postgres contention - 3 of 6 DB-backed suites still hit the
    // 180s beforeAll timeout in one run even with maxThreads: 4, since nothing stops
    // 4+ of the ~6 Postgres-backed suites from landing in the same worker batch
    // together. Splitting into projects serializes ONLY the suites that actually spin
    // up embedded-postgres (the real bottleneck) relative to each other, while the
    // ~25 fast unit suites keep full default parallelism - unlike fileParallelism:
    // false, which was tried once, forced EVERYTHING serial, and made total runtime
    // worse (121s -> 489s). Raise the integration project's suite count expectation
    // if this repo adds more embedded-postgres suites and contention returns even
    // serialized (shouldn't happen - serial means one Postgres instance at a time).
    projects: [
      {
        extends: true,
        test: {
          name: "integration",
          include: [
            "**/*.integration.test.ts",
            // ponytail: misnamed - runner.unit.test.ts also starts a real embedded
            // Postgres despite its filename, and needs the same serialization.
            "**/runner.unit.test.ts",
          ],
          exclude: ["**/node_modules/**", "**/dist/**"],
          poolOptions: {
            threads: {
              singleThread: true,
            },
          },
        },
      },
      {
        extends: true,
        test: {
          name: "unit",
          exclude: [
            "**/node_modules/**",
            "**/dist/**",
            "**/*.integration.test.ts",
            "**/runner.unit.test.ts",
          ],
        },
      },
    ],
  },
});
