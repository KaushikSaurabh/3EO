import { describe, it, expect } from "vitest";
import { RateLimiter } from "./rate-limiter.js";

describe("RateLimiter", () => {
  it("allows up to maxTokens immediate acquisitions, then denies", () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(3, 1, () => clock.t);
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(false);
  });

  it("refills at the configured rate over simulated time", () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(1, 1, () => clock.t); // 1 token/sec
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(false); // bucket empty

    clock.t += 500; // only half a second passed
    expect(limiter.tryAcquire()).toBe(false);

    clock.t += 600; // now 1.1s since last acquire — one token available
    expect(limiter.tryAcquire()).toBe(true);
  });

  it("never exceeds maxTokens even after a long idle period", () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(2, 10, () => clock.t); // fast refill
    clock.t += 60_000; // 1 minute idle — would be 600 tokens uncapped
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(true);
    expect(limiter.tryAcquire()).toBe(false); // capped at 2, not 600
  });

  it("msUntilNextToken reports 0 when a token is available", () => {
    const limiter = new RateLimiter(1, 1);
    expect(limiter.msUntilNextToken()).toBe(0);
  });

  it("msUntilNextToken reports a positive wait once exhausted", () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(1, 1, () => clock.t);
    limiter.tryAcquire();
    expect(limiter.msUntilNextToken()).toBeGreaterThan(0);
  });

  it("acquire() waits via the injected sleep function instead of denying", async () => {
    const clock = { t: 1_000_000 };
    const limiter = new RateLimiter(1, 2, () => clock.t); // 2 tokens/sec
    const sleeps: number[] = [];
    await limiter.acquire(async (ms) => {
      sleeps.push(ms);
      clock.t += ms; // simulate time actually passing
    });
    await limiter.acquire(async (ms) => {
      sleeps.push(ms);
      clock.t += ms;
    });
    expect(sleeps.length).toBe(1); // first acquire was free, second had to wait
    expect(sleeps[0]).toBeGreaterThan(0);
  });
});
