import { describe, it, expect, vi, afterEach } from "vitest";
import { pathToFileURL } from "node:url";

// Importing the entrypoint loads every task module and its dependencies: ~9s cold on this machine,
// over vitest's 5s default. A slow import is not a failure; a hang would still hit this ceiling.
describe("index entrypoint", { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("exports runner components", async () => {
    const mod = await import("./index.js");
    expect(mod.runTick).toBeDefined();
    expect(mod.createDefaultRegistry).toBeDefined();
    expect(mod.calculateNextRunAt).toBeDefined();
  });

  it("self-invocation guard prevents main from running when imported as a module", async () => {
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);
    await import("./index.js");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("Self-invocation guard works correctly using pathToFileURL", () => {
    // Platform-aware: a POSIX-style fake path has no drive letter, so on
    // Windows pathToFileURL correctly resolves it onto the current drive
    // (e.g. file:///C:/projects/...) - asserting a hardcoded POSIX-only URL
    // here fails deterministically on every Windows machine, which is the
    // same platform this guard itself exists to fix (see index.ts comment).
    const fakePath =
      process.platform === "win32" ? "C:\\projects\\3eo\\apps\\runner\\src\\index.ts" : "/projects/3eo/apps/runner/src/index.ts";
    const convertedUrl = pathToFileURL(fakePath).href;
    const expectedUrl =
      process.platform === "win32" ? "file:///C:/projects/3eo/apps/runner/src/index.ts" : "file:///projects/3eo/apps/runner/src/index.ts";
    expect(convertedUrl).toBe(expectedUrl);
  });
});
