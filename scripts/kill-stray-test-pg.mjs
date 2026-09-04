// ponytail: self-healing pretest step. A prior run that hung (e.g. an
// embedded-postgres beforeAll timeout) can leave postgres.exe still bound to
// its test port - the next run then waits the full 180s for a port that was
// never going to free itself. This frees known test ports before vitest
// starts. Add a new port here whenever a new *.integration.test.ts (or
// runner.unit.test.ts-style DB test) claims one - see startTestDb() callers.
import { execFileSync } from "node:child_process";
import net from "node:net";

const TEST_PORTS = [25434, 25435, 25436, 25437, 25439, 25440, 25441];
// 25438 is db:dev's persistent dev DB, deliberately excluded - killing it
// would nuke a database Johnny may have running on purpose.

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
