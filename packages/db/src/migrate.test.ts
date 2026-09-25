import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { applyMigrations } from "./migrate.js";

/**
 * A real temp directory of .sql files, not a mocked fs - the thing under
 * test is "does the right SQL run in the right order against the pool,
 * tracked correctly," and a fake fs risks testing the mock instead of the
 * logic. The pool itself IS mocked (no real Postgres needed for this).
 */
function makeMigrationsDir(files: Record<string, string>): string {
  const dir = path.join(os.tmpdir(), `migrate-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  for (const [name, sql] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), sql, "utf-8");
  }
  return dir;
}

function makeMockPool(appliedNames: string[] = [], opts: { migrationsTableExists?: boolean; failOnMigrationBody?: string } = {}) {
  const { migrationsTableExists = true, failOnMigrationBody } = opts;
  const queries: string[] = [];
  const query = vi.fn((sql: string) => {
    if (failOnMigrationBody && sql.includes(failOnMigrationBody)) {
      return Promise.reject(new Error(`Simulated migration failure for ${failOnMigrationBody}`));
    }
    queries.push(sql);
    if (sql.includes("to_regclass")) {
      return Promise.resolve({ rows: [{ exists: migrationsTableExists }] });
    }
    if (sql.trim().startsWith("SELECT name FROM _migrations")) {
      return Promise.resolve({ rows: appliedNames.map((name) => ({ name })) });
    }
    return Promise.resolve({ rows: [] });
  });
  return { pool: { query } as unknown as import("pg").Pool, queries };
}

describe("applyMigrations", () => {
  let dir: string;

  beforeEach(() => {
    dir = "";
  });

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("applies every migration file in filename order when none are tracked yet", async () => {
    dir = makeMigrationsDir({
      "0002_second.sql": "-- second",
      "0001_first.sql": "-- first",
    });
    const { pool, queries } = makeMockPool([]);

    const result = await applyMigrations(pool, { migrationsDir: dir });

    expect(result.applied).toEqual(["0001_first.sql", "0002_second.sql"]);
    // The two migration SQL bodies must have run in filename order, not
    // directory-listing order.
    const firstIdx = queries.findIndex((q) => q.includes("-- first"));
    const secondIdx = queries.findIndex((q) => q.includes("-- second"));
    expect(firstIdx).toBeGreaterThanOrEqual(0);
    expect(secondIdx).toBeGreaterThan(firstIdx);
  });

  it("skips already-tracked migrations - the exact bug this exists to prevent", async () => {
    dir = makeMigrationsDir({
      "0001_first.sql": "-- first",
      "0002_second.sql": "-- second",
    });
    const { pool, queries } = makeMockPool(["0001_first.sql"]);

    const result = await applyMigrations(pool, { migrationsDir: dir });

    expect(result.applied).toEqual(["0002_second.sql"]);
    expect(queries.some((q) => q.includes("-- first"))).toBe(false);
  });

  it("is a clean no-op when every migration is already tracked", async () => {
    dir = makeMigrationsDir({ "0001_first.sql": "-- first" });
    const { pool } = makeMockPool(["0001_first.sql"]);

    const result = await applyMigrations(pool, { migrationsDir: dir });

    expect(result.applied).toEqual([]);
  });

  it("ignores non-.sql files in the migrations directory", async () => {
    dir = makeMigrationsDir({ "0001_first.sql": "-- first", "README.md": "not a migration" });
    const { pool } = makeMockPool([]);

    const result = await applyMigrations(pool, { migrationsDir: dir });

    expect(result.applied).toEqual(["0001_first.sql"]);
  });

  it("never attempts CREATE TABLE when _migrations already exists - real prod bug, 2026-09-15: the production role lost CREATE on schema public, and a plain IF NOT EXISTS checks that privilege unconditionally even against an existing table", async () => {
    dir = makeMigrationsDir({ "0001_first.sql": "-- first" });
    const { pool, queries } = makeMockPool([], { migrationsTableExists: true });

    await applyMigrations(pool, { migrationsDir: dir });

    expect(queries.some((q) => q.includes("CREATE TABLE"))).toBe(false);
  });

  it("still creates _migrations on a genuinely fresh database", async () => {
    dir = makeMigrationsDir({ "0001_first.sql": "-- first" });
    const { pool, queries } = makeMockPool([], { migrationsTableExists: false });

    await applyMigrations(pool, { migrationsDir: dir });

    expect(queries.some((q) => q.includes("CREATE TABLE") && q.includes("_migrations"))).toBe(true);
  });

  it("aborts cleanly on migration failure, surfaces the error, and does not record the failed migration", async () => {
    dir = makeMigrationsDir({
      "0001_first.sql": "-- first",
      "0002_second.sql": "-- syntax error here",
      "0003_third.sql": "-- third",
    });
    const { pool, queries } = makeMockPool([], { failOnMigrationBody: "-- syntax error here" });

    await expect(applyMigrations(pool, { migrationsDir: dir })).rejects.toThrow("Simulated migration failure for -- syntax error here");

    // The first migration should have been applied and recorded
    expect(queries.some((q) => q.includes("-- first"))).toBe(true);
    expect(queries.some((q) => q.includes("INSERT INTO _migrations (name) VALUES ($1)"))).toBe(true);

    // The second migration's body threw (it's not in `queries` because our mock throws before pushing to `queries`),
    // and it shouldn't have been recorded
    const inserts = queries.filter((q) => q.includes("INSERT INTO _migrations"));
    expect(inserts.length).toBe(1); // Only 0001 was inserted

    // The third migration shouldn't have been attempted at all
    expect(queries.some((q) => q.includes("-- third"))).toBe(false);
  });
});
