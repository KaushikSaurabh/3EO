import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // ponytail: tsc -b now emits dist/*.test.js next to src/*.test.ts; without this,
    // vitest discovers and runs both copies of every suite (double test count, and
    // DB-backed suites collide on the same hardcoded embedded-postgres port/dir).
    exclude: ["**/node_modules/**", "**/dist/**"],
    // ponytail: capping worker concurrency globally (maxThreads) bounded but didn't
    // eliminate embedded-postgres contention. The first attempt at fixing that via
    // projects used poolOptions.threads.singleThread: true, which was the WRONG
    // setting - it reduces the worker/thread count to one, but vitest still processes
    // multiple test files concurrently within that single thread via normal async
    // interleaving, so beforeAll hooks across files were still racing to start
    // Postgres at the same time (made it worse - 4/6 timeouts instead of 3/6). The
    // setting that actually forces test FILES to run one at a time is
    // fileParallelism: false - the same one reverted once already for being applied
    // GLOBALLY (forced every suite serial, runtime 121s -> 489s). The fix to that
    // mistake isn't avoiding fileParallelism: false, it's scoping it correctly: only
    // inside the "integration" project below, so the ~6 embedded-postgres suites run
    // strictly one after another (one real Postgres instance at a time, no
    // contention possible) while the ~25 fast unit suites in the "unit" project keep
    // full default parallelism.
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
          fileParallelism: false,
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
