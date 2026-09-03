import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { startRunnerLoop } from "./loop.js";
import type { RunTickResult } from "./runner.js";
import type { Logger } from "@3eo/tasks";

describe("startRunnerLoop unit tests", () => {
  let mockLogger: Logger;

  beforeEach(() => {
    vi.useFakeTimers();
    mockLogger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("executes the first tick immediately and schedules subsequent ticks on interval", async () => {
    const runTickFn = vi.fn().mockResolvedValue({
      processedCount: 1,
      succeededCount: 1,
      failedCount: 0,
      skippedCount: 0,
    } as RunTickResult);

    const controller = new AbortController();
    const intervalMs = 60_000;

    const { stop, promise } = startRunnerLoop({
      runTickFn,
      intervalMs,
      logger: mockLogger,
      signal: controller.signal,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(runTickFn).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(runTickFn).toHaveBeenCalledTimes(2);

    await stop();
    await promise;

    await vi.advanceTimersByTimeAsync(intervalMs * 5);
    expect(runTickFn).toHaveBeenCalledTimes(2);
  });

  it("catches errors thrown during runTick without stopping the loop", async () => {
    const runTickFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("Database connection lost"))
      .mockResolvedValueOnce({
        processedCount: 2,
        succeededCount: 2,
        failedCount: 0,
        skippedCount: 0,
      } as RunTickResult);

    const intervalMs = 30_000;

    const { stop, promise } = startRunnerLoop({
      runTickFn,
      intervalMs,
      logger: mockLogger,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(runTickFn).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining("Database connection lost"),
      expect.anything()
    );

    await vi.advanceTimersByTimeAsync(intervalMs);
    expect(runTickFn).toHaveBeenCalledTimes(2);

    await stop();
    await promise;
  });

  it("stops scheduling on abort signal and triggers onShutdown hook", async () => {
    const runTickFn = vi.fn().mockResolvedValue({
      processedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      skippedCount: 0,
    } as RunTickResult);

    const onShutdown = vi.fn().mockResolvedValue(undefined);
    const controller = new AbortController();

    const { promise } = startRunnerLoop({
      runTickFn,
      intervalMs: 10_000,
      logger: mockLogger,
      signal: controller.signal,
      onShutdown,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(runTickFn).toHaveBeenCalledTimes(1);

    controller.abort();
    await promise;

    expect(onShutdown).toHaveBeenCalledTimes(1);
  });
});
