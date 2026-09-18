import http from "node:http";
import { sql } from "kysely";
import { createDb, withTenant } from "@3eo/db";
import { fetchStatusData } from "./data.js";
import { renderStatusHtml } from "./render.js";

// ponytail: no .env loader runs for this entrypoint (npm run status:dev
// calls tsx directly), so a bare `npm run status:dev` with nothing exported
// used to silently point at a local port nothing listens on and 500 on
// every request. Falling back to SUPABASE_DATABASE_URL means the common
// case - "show me the real pilot data" - works with zero setup.
const DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.SUPABASE_DATABASE_URL ||
  "postgres://app_user:app_user@localhost:5432/threeeo";
const PORT = parseInt(process.env.PORT || "8080", 10);
const HOST = "0.0.0.0"; // Bound to 0.0.0.0 for LAN availability during local testing.

export function createStatusServer(db: ReturnType<typeof createDb>) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    // Special-cased before the blanket non-GET rejection below - the only
    // mutation this internal tool exposes. A bodyless POST with the id in
    // the path avoids needing a body parser (raw node:http has none).
    const artifactMatch = url.pathname.match(/^\/artifacts\/([0-9a-fA-F-]{36})\/approve$/);
    const offboardMatch = url.pathname.match(/^\/tenants\/([0-9a-fA-F-]{36})\/offboard$/);
    const reactivateMatch = url.pathname.match(/^\/tenants\/([0-9a-fA-F-]{36})\/reactivate$/);

    if (req.method === "POST" && offboardMatch) {
      const tenantId = offboardMatch[1]!;
      try {
        await db.updateTable("tenants")
          .set({ suspend_at: sql`now() + interval '30 days'` })
          .where("id", "=", tenantId)
          // Idempotent-safe: if already set, don't extend it further
          .where("suspend_at", "is", null)
          .execute();
        res.writeHead(302, { "Location": "/" });
        res.end();
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(`Failed to offboard tenant: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    if (req.method === "POST" && reactivateMatch) {
      const tenantId = reactivateMatch[1]!;
      try {
        await db.updateTable("tenants")
          .set({ suspend_at: null })
          .where("id", "=", tenantId)
          .execute();
        res.writeHead(302, { "Location": "/" });
        res.end();
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(`Failed to reactivate tenant: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    if (req.method === "POST" && artifactMatch) {
      const artifactId = artifactMatch[1]!;
      try {
        // artifacts has a real per-tenant RLS policy (unlike tenants/tasks,
        // which have RLS disabled entirely) and we don't know which tenant
        // owns this id from the URL alone. Same approach fetchStatusData
        // already uses below: loop the (few, pilot-scale) tenants and let
        // RLS naturally no-op every scope but the owning one. A bare
        // unscoped update here would also hit a real pre-existing gap in
        // 0002_artifacts.sql's policy - current_setting(...)::uuid casts a
        // leftover empty string from an earlier withTenant() on the same
        // pooled connection straight to an error, instead of NULL - so this
        // isn't just the tidy option, it avoids that crash too.
        const tenants = await db.selectFrom("tenants").select("id").execute();
        let updated = false;
        for (const t of tenants) {
          const result = await withTenant(db, t.id, (trx) =>
            trx.updateTable("artifacts")
              .set({ status: "approved", approved_at: new Date() })
              .where("id", "=", artifactId)
              .executeTakeFirst()
          );
          if (result.numUpdatedRows > 0n) {
            updated = true;
            break;
          }
        }
        if (!updated) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Artifact not found");
          return;
        }
        res.writeHead(302, { "Location": "/" });
        res.end();
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(`Failed to approve artifact: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    if (req.method !== "GET") {
      res.writeHead(405, { "Content-Type": "text/plain" });
      res.end("Method Not Allowed");
      return;
    }

    if (url.pathname === "/healthz") {
      try {
        await sql`select 1`.execute(db);
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("OK");
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(`Database connection failure: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    if (url.pathname === "/") {
      try {
        const data = await fetchStatusData(db, 50);
        const html = renderStatusHtml(data);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end(`Internal Server Error: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  });
}

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  const db = createDb(DATABASE_URL);
  const server = createStatusServer(db);

  server.listen(PORT, HOST, () => {
    console.log(`Status page listening on http://${HOST}:${PORT} (LAN access)`);
  });
}
