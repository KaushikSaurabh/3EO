import { describe, it, expect } from "vitest";
import { formatLogicalPeriod } from "./logical-period.js";

describe("formatLogicalPeriod", () => {
  it("formats daily cadence as YYYY-MM-DD", () => {
    const date = new Date("2026-09-02T15:30:00Z");
    expect(formatLogicalPeriod("daily", date)).toBe("2026-09-02");
  });

  it("formats weekly cadence as ISO Monday YYYY-MM-DD", () => {
    // 2026-09-02 is a Wednesday. ISO Monday for that week is 2026-08-31.
    const wednesday = new Date("2026-09-02T10:00:00Z");
    expect(formatLogicalPeriod("weekly", wednesday)).toBe("2026-08-31");

    // 2026-08-31 is Monday itself.
    const monday = new Date("2026-08-31T08:00:00Z");
    expect(formatLogicalPeriod("weekly", monday)).toBe("2026-08-31");

    // 2026-09-06 is Sunday. ISO Monday for that week is 2026-08-31.
    const sunday = new Date("2026-09-06T20:00:00Z");
    expect(formatLogicalPeriod("weekly", sunday)).toBe("2026-08-31");
  });

  it("formats monthly cadence as YYYY-MM", () => {
    const date = new Date("2026-09-02T00:00:00Z");
    expect(formatLogicalPeriod("monthly", date)).toBe("2026-09");
  });
});

describe("hourly cadence (queue-draining tasks run on every tick)", () => {
  it("gives a different period for each hour, so the once-per-period guard never blocks the next tick", () => {
    expect(formatLogicalPeriod("hourly", new Date("2026-12-07T08:09:00Z"))).toBe("2026-12-07T08");
    expect(formatLogicalPeriod("hourly", new Date("2026-12-07T16:08:00Z"))).toBe("2026-12-07T16");
    expect(formatLogicalPeriod("hourly", new Date("2026-12-07T09:00:00Z"))).not.toBe(formatLogicalPeriod("hourly", new Date("2026-12-07T08:59:59Z")));
  });
});
