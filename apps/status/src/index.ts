import http from "node:http";
import { sql } from "kysely";
import { createDb } from "@3eo/db";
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
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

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
