import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { safeNext } from "./supabase/config";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// Does this file reach fetchPilotTenant (the authorization choke point), directly or through
// the "@/..." modules it imports (followed up to 3 hops)?
function reachesChokePoint(file: string, seen = new Set<string>(), depth = 0): boolean {
  if (seen.has(file) || depth > 3) return false;
  seen.add(file);
  const text = readFileSync(file, "utf8");
  // A real CALL, not an import or a comment that merely mentions the name.
  if (/\b(fetchPilotTenant|fetchFindingPageData)\(/.test(text) && file !== join(SRC, "lib", "tenant-data.ts")) return true;
  return Array.from(text.matchAll(/from "@\/([^"]+)"/g)).some((m) => {
    const base = join(SRC, m[1]!);
    const target = [".tsx", ".ts"].map((ext) => base + ext).find((p) => { try { return statSync(p).isFile(); } catch { return false; } });
    return !!target && reachesChokePoint(target, seen, depth + 1);
  });
}

describe("every data page goes through the authorization choke point", () => {
  const PUBLIC = [/app[\\/]login[\\/]/, /app[\\/]auth[\\/]/];
  const files = walk(join(SRC, "app")).filter((f) => /[\\/](page\.tsx|route\.ts|actions\.ts)$/.test(f) && !PUBLIC.some((p) => p.test(f)));

  it("finds the pages", () => expect(files.length).toBeGreaterThan(20));

  for (const file of files) {
    it(relative(SRC, file), () => expect(reachesChokePoint(file), `${relative(SRC, file)} reads no brand through fetchPilotTenant`).toBe(true));
  }
});

// The Overview once chose "the oldest tenant" inside its own data function and so bypassed the
// access check entirely, while the page still looked guarded. A data function must receive the
// brand its caller authorized; only these two files may pick one.
describe("no data function chooses a tenant on its own", () => {
  const ALLOWED = [join(SRC, "lib", "tenant-data.ts"), join(SRC, "lib", "auth-data.ts")];
  const sources = walk(SRC).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.(test|ui-test|integration\.test)\./.test(f) && !ALLOWED.includes(f));

  for (const file of sources) {
    it(relative(SRC, file), () => {
      const text = readFileSync(file, "utf8");
      expect(/selectFrom\("tenants"\)[\s\S]*?\.limit\(1\)/.test(text), "selects an arbitrary tenant with limit(1)").toBe(false);
    });
  }
});

describe("safeNext only allows same-site relative paths", () => {
  it.each([
    ["/reports", "/reports"],
    ["/findings/abc?x=1", "/findings/abc?x=1"],
    [null, "/"],
    ["", "/"],
    ["https://evil.test", "/"],
    ["//evil.test", "/"],
    ["/\\evil.test", "/"],
    ["javascript:alert(1)", "/"],
    ["/login", "/"],
    ["/auth/callback", "/"],
    // parser differentials: the URL parser strips tab/CR/LF, turning these into "//evil.test"
    ["/\t/evil.test", "/"],
    ["/\n/evil.test", "/"],
    ["/\r/evil.test", "/"],
    ["/\u0000/evil.test", "/"],
    ["/%2F/evil.test", "/%2F/evil.test"],
    ["/a/../../evil.test", "/evil.test"],
    // normalization that creates a leading "//" after parsing
    ["/.//evil.test", "/"],
    ["/a/..//evil.test", "/"],
    ["/././/evil.test", "/"],
    ["/ok/./page", "/ok/page"],
  ])("%s -> %s", (input, expected) => expect(safeNext(input)).toBe(expected));
});
