// Starts the web app on http://localhost:3100 against the REAL (Supabase) database, so sign-in works
// with the real users table. Reads SUPABASE_DATABASE_URL straight from the repo-root .env (line by
// line: that file is not shell-sourceable) and hands it to Next as DATABASE_URL. Read-mostly: the app
// writes only when you approve an artifact or save the brand setup.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const env = readFileSync(new URL("../.env", import.meta.url), "utf8");
const line = env.split(/\r?\n/).find((l) => l.startsWith("SUPABASE_DATABASE_URL="));
if (!line) {
  console.error("SUPABASE_DATABASE_URL is not set in .env");
  process.exit(1);
}

const child = spawn("npx", ["next", "dev", "--webpack", "--port", "3100"], {
  cwd: new URL("../apps/web", import.meta.url),
  env: { ...process.env, DATABASE_URL: line.slice("SUPABASE_DATABASE_URL=".length).trim() },
  stdio: "inherit",
  shell: true,
});
child.on("exit", (code) => process.exit(code ?? 0));
