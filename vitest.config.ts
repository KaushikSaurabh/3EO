import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // ponytail: tsc -b now emits dist/*.test.js next to src/*.test.ts; without this,
    // vitest discovers and runs both copies of every suite (double test count, and
    // DB-backed suites collide on the same hardcoded embedded-postgres port/dir).
    exclude: ["**/node_modules/**", "**/dist/**"],
    // ponytail: 6 suites now spin up their own embedded-postgres instance (schema,
    // deliverables, runner.unit, runner.integration, status, dev-db). Unbounded worker
    // parallelism starts them all at once and starves one instance shared_buffers probe
    // under contention (Windows), seen as a 180s beforeAll/hook timeout. fileParallelism:
    // false was tried once and made it worse (forces ALL suites serial, not just DB ones).
    // Capping worker count bounds contention without killing parallelism; raise if this
    // repo grows enough Postgres-backed suites to still contend at this ceiling.
    poolOptions: {
      threads: {
        maxThreads: 4,
      },
    },
  },
});
