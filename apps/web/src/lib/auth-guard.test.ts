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
  if (/fetchPilotTenant|fetchFindingPageData/.test(text) && file !== join(SRC, "lib", "tenant-data.ts")) return true;
  return Array.from(text.matchAll(/from "@\/([^"]+)"/g)).some((m) => {
    const base = join(SRC, m[1]!);
    const target = [".tsx", ".ts"].map((ext) => base + ext).find((p) => { try { return statSync(p).isFile(); } catch { return false; } });
    return !!target && reachesChokePoint(target, seen, depth + 1);
  });
}

describe("every data page goes through the authorization choke point", () => {
  const PUBLIC = [/app[\\/]login[\\/]/, /app[\\/]auth[\\/]/];
  const files = walk(join(SRC, "app")).filter((f) => /[\\/](page\.tsx|route\.ts)$/.test(f) && !PUBLIC.some((p) => p.test(f)));

  it("finds the pages", () => expect(files.length).toBeGreaterThan(20));

  for (const file of files) {
    it(relative(SRC, file), () => expect(reachesChokePoint(file), `${relative(SRC, file)} reads no brand through fetchPilotTenant`).toBe(true));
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
  ])("%s -> %s", (input, expected) => expect(safeNext(input)).toBe(expected));
});
