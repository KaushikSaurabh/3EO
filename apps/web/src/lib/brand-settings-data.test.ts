import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG_ITEMS } from "./brand-settings-data";

// The settings page's "needed by" mapping is hand-derived from the runner registry.
// This fails when the two drift, instead of the page quietly showing wrong readiness.
const registry = readFileSync(new URL("../../../runner/src/registry.ts", import.meta.url), "utf8");

describe("brand settings config map vs runner registry", () => {
  it("only names tasks that exist in the registry", () => {
    const keys = new Set(Array.from(registry.matchAll(/\n    "([a-z0-9-]+)": \{/g), (m) => m[1]));
    for (const item of CONFIG_ITEMS) for (const task of item.usedBy) expect(keys, `${task} (${item.provider}/${item.type})`).toContain(task);
  });

  it("covers every tenant property the registry reads", () => {
    const known = new Set(CONFIG_ITEMS.map((item) => `${item.provider}/${item.type}`));
    const read = Array.from(registry.matchAll(/getProperty\(\s*trx,\s*tenantId,\s*"([a-z0-9_]+)",\s*"([a-z0-9_]+)"/g), (m) => `${m[1]}/${m[2]}`);
    // competitor_names is derived text-matching input, not a setting a brand is asked for.
    for (const key of new Set(read)) if (key !== "seo/competitor_names") expect(known, key).toContain(key);
  });
});
