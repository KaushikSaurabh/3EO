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
// Default localhost-only, matching BUILD_PLAN.md's posture ("apps/status
// stays internal-only permanently" - SSH tunnel/VPN, not a public bind).
// STATUS_HOST is the explicit, deliberate opt-in for anyone who really does
// need LAN/container-network access.
const HOST = process.env.STATUS_HOST || "127.0.0.1";

export function createStatusServer(db: ReturnType<typeof createDb>) {
  // Shared-secret gate on the one mutating route (POST .../approve) - defense
  // in depth for a deployment that does set STATUS_HOST wider than localhost.
  // Read per-server-creation (not module load) so it reflects the env at the
  // time the caller actually stood the server up. Left unset, the route
  // stays open (matches this app's pre-existing local/tunnel-only trust
  // model and the existing integration tests).
  const approveSecret = process.env.STATUS_APPROVE_SECRET;
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    // Special-cased before the blanket non-GET rejection below - the only
    // mutation this internal tool exposes. A bodyless POST with the id in
    // the path avoids needing a body parser (raw node:http has none).
    const artifactMatch = url.pathname.match(/^\/artifacts\/([0-9a-fA-F-]{36})\/approve$/);
    if (req.method === "POST" && artifactMatch) {
      if (approveSecret && req.headers["x-status-secret"] !== approveSecret) {
        res.writeHead(401, { "Content-Type": "text/plain" });
        res.end("Unauthorized");
        return;
      }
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
        const tenantId = url.searchParams.get("tenant_id");
        const data = await fetchStatusData(db, 50, tenantId);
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
