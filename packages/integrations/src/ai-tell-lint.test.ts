import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

// Runs scripts/ai_tell_lint.py's own self-check (_demo): profiles, banned vocab, dashes, negative
// parallelism, chat residue. Without this, editing the lint's rules could silently break the gate.
const script = path.resolve(__dirname, "../../../scripts/ai_tell_lint.py");

function python(): string | null {
  for (const bin of ["python3", "python"]) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch { /* try the next one */ }
  }
  return null;
}

describe("scripts/ai_tell_lint.py", () => {
  const bin = python();

  it.skipIf(!bin)("passes its own self-check", () => {
    const out = execFileSync(bin!, ["-c", "import sys; sys.path.insert(0, sys.argv[1]); import ai_tell_lint; ai_tell_lint._demo()", path.dirname(script)], { encoding: "utf8" });
    expect(out).toContain("demo ok");
  });

  it.skipIf(!bin)("rejects an unknown profile instead of silently linting as prose", () => {
    expect(() => execFileSync(bin!, [script, script, "--profile", "nonsense"], { stdio: "pipe" })).toThrow();
  });
});
