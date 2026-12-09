// ponytail: self-healing pretest step. A prior run that hung (e.g. an
// embedded-postgres beforeAll timeout) can leave postgres.exe still bound to
// its test port - the next run then waits the full 180s for a port that was
// never going to free itself. This frees known test ports before vitest
// starts. Add a new port here whenever a new *.integration.test.ts (or
// runner.unit.test.ts-style DB test) claims one - see startTestDb() callers.
import { execFileSync } from "node:child_process";
import net from "node:net";

// Renumbered 2026-09-07 off 25434-25441 - that range proved chronically
// poisoned on this machine (beforeAll hangs at "selecting default
// shared_buffers" even with zero orphan processes and clean temp dirs,
// while a genuinely fresh port number starts in seconds every time; root
// cause never pinned down, hypothesized as a stale named shared-memory
// object tied to the specific port). 25950-25956 are fresh as of this
// change - if this range gets poisoned too, renumber again rather than
// re-fight the same symptom a third time.
// 25954 (dev-db.integration.test.ts's own port) confirmed chronically
// poisoned too, 2026-09-11 - same symptom, moved to 25958 rather than
// re-fight it a third time, matching this file's own advice above.
const TEST_PORTS = [25950, 25951, 25952, 25953, 25955, 25956, 25958, 25960, 25962, 25964, 25972, 25973, 25974, 25975, 25976, 25977, 25978, 25979, 25980, 25981, 25982, 25983, 25984, 25985, 25986];
// 25438 was db:dev's persistent dev DB port under the old range,
// deliberately excluded from this kill-list - killing it would nuke a
// database Johnny may have running on purpose. (dev-db.integration.test.ts
// uses its own throwaway port, now 25958, unrelated to the real dev DB.)

function isFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

function pidsOnPort(port) {
  let out;
  try {
    out = execFileSync("netstat", ["-ano", "-p", "tcp"], { encoding: "utf-8" });
  } catch {
    return [];
  }
  const pids = new Set();
  for (const line of out.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    // netstat columns: Proto  Local Address  Foreign Address  State  PID
    if (cols[1]?.endsWith(`:${port}`) && /^\d+$/.test(cols.at(-1))) {
      pids.add(cols.at(-1));
    }
  }
  return [...pids];
}

function killPort(port) {
  for (const pid of pidsOnPort(port)) {
    try {
      execFileSync("taskkill", ["/F", "/PID", pid], { stdio: "ignore" });
      console.log(`[pretest] killed stray process ${pid} on port ${port}`);
    } catch {
      // already gone - fine
    }
  }
}

for (const port of TEST_PORTS) {
  if (!(await isFree(port))) {
    killPort(port);
  }
}

// Orphaned postgres worker processes (their postmaster is gone) keep the test data directory locked, so the next
// run's initdb fails with "directory exists but is not empty". Kill only orphans: a worker whose parent process
// no longer exists. The persistent dev DB's workers have a live parent, so they are never touched.
try {
  const ps = `$all = Get-CimInstance Win32_Process; $ids = $all | ForEach-Object { $_.ProcessId }; ` +
    `$all | Where-Object { $_.Name -eq 'postgres.exe' -and $_.CommandLine -like '*embedded-postgres*' -and ($ids -notcontains $_.ParentProcessId) } | ` +
    `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $_.ProcessId }`;
  const killed = execFileSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf-8" }).trim();
  if (killed) console.log(`[pretest] killed orphaned postgres workers: ${killed.split(/\s+/).join(", ")}`);
} catch {
  // best effort
}

// Stale data directories from a run that did not tear down. Only for ports that are free now.
import { rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
for (const base of ["packages/db", "apps/web", "apps/runner", "packages/tasks", "."]) {
  let names = [];
  try { names = readdirSync(base); } catch { continue; }
  for (const name of names) {
    const m = /^\.tmp-pg-(\d+)$/.exec(name);
    if (m && TEST_PORTS.includes(Number(m[1])) && (await isFree(Number(m[1])))) {
      try { rmSync(join(base, name), { recursive: true, force: true }); console.log(`[pretest] removed stale ${join(base, name)}`); } catch { /* still locked: leave it */ }
    }
  }
}
