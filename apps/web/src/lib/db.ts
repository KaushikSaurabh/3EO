// Deep import, not the "@3eo/db" barrel: the barrel's index.ts also
// re-exports dev-db.ts, a dev/test-only embedded-Postgres helper that pulls
// in platform-specific optional binary packages (@embedded-postgres/*) -
// harmless for tsx/vitest consumers since the function is simply never
// called, but webpack's static module resolution tries to resolve the
// whole import graph regardless and fails production builds on it.
import { createDb } from "@3eo/db/src/client.js";
import type { Database } from "@3eo/db/src/types.js";
import type { Kysely } from "kysely";

// Same fallback as apps/status/src/index.ts - "show me the real pilot data"
// works with zero setup. Cached on globalThis so Next's dev-mode module
// reloading doesn't open a fresh pg.Pool on every hot reload.
const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.SUPABASE_DATABASE_URL ||
  "postgres://app_user:app_user@localhost:5432/threeeo";

const globalForDb = globalThis as unknown as { __3eoDb?: Kysely<Database> };

export const db: Kysely<Database> = globalForDb.__3eoDb ?? createDb(DATABASE_URL);

if (process.env.NODE_ENV !== "production") {
  globalForDb.__3eoDb = db;
}
