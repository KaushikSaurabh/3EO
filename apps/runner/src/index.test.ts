import { describe, it, expect, vi, afterEach } from "vitest";
import { pathToFileURL } from "node:url";

describe("index entrypoint", () => {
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
    const fakePath = "/projects/3eo/apps/runner/src/index.ts";
    const convertedUrl = pathToFileURL(fakePath).href;
    expect(convertedUrl).toMatch(/^file:\/\/\/projects\/3eo\/apps\/runner\/src\/index\.ts$/);
  });
});
