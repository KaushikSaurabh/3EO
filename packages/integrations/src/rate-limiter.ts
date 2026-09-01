/**
 * Shared token-bucket rate limiter for every external API call in
 * /packages/integrations — GSC, PSI (~1 req/s practical), and GA4 all
 * have real per-minute/per-day quotas that a sequential per-client
 * loop can burst into. This lives once here, not reimplemented per
 * task module (BUILD_PLAN.md §1).
 */
export class RateLimiter {
  private tokens: number;
  private lastRefillMs: number;
  private now: () => number;

  constructor(
    private readonly maxTokens: number,
    private readonly refillPerSecond: number,
    now: () => number = Date.now
  ) {
    this.tokens = maxTokens;
    this.now = now;
    this.lastRefillMs = now();
  }

  private refill(): void {
    const nowMs = this.now();
    const elapsedSeconds = (nowMs - this.lastRefillMs) / 1000;
    if (elapsedSeconds <= 0) return;
    this.tokens = Math.min(
      this.maxTokens,
      this.tokens + elapsedSeconds * this.refillPerSecond
    );
    this.lastRefillMs = nowMs;
  }

  /** True and consumes a token if one is available right now; false otherwise. */
  tryAcquire(): boolean {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  /** Milliseconds to wait before a token will next be available. 0 if one is available now. */
  msUntilNextToken(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    const deficit = 1 - this.tokens;
    return Math.ceil((deficit / this.refillPerSecond) * 1000);
  }

  /** Waits (real setTimeout) until a token is available, then consumes it. */
  async acquire(sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<void> {
    while (!this.tryAcquire()) {
      await sleep(this.msUntilNextToken());
    }
  }
}
