import { describe, it, expect, vi } from "vitest";
import { backlinkListTask } from "./index.js";
import type { StepContext, BacklinkItem } from "../types.js";

describe("backlinkListTask", () => {
  const step = backlinkListTask.steps[0];

  const mockDb = {
    insertInto: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    returningAll: vi.fn().mockReturnThis(),
    executeTakeFirstOrThrow: vi.fn().mockResolvedValue({ id: "art_123" }),
  };

  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const mockUsage = {
    record: vi.fn(),
  };

  const mockDataforseoClient = {
    fetchBacklinksList: vi.fn(),
  };

  const ctx: StepContext = {
    tenantId: "tenant_1",
    db: mockDb as any,
    logger: mockLogger,
    usage: mockUsage,
    clients: {
      dataforseo: mockDataforseoClient as any,
    },
  };

  const input = {
    target: "example.com",
    limit: 50,
    runId: "run_1",
  };

  it("throws clear error if dataforseo client is missing", async () => {
    const noClientCtx = {
      ...ctx,
      clients: {},
    };

    await expect(step.run(noClientCtx, input)).rejects.toThrow(
      "backlink-list: dataforseo client is not configured on ctx.clients.dataforseo"
    );

    expect(mockUsage.record).not.toHaveBeenCalled();
    expect(mockDb.insertInto).not.toHaveBeenCalled();
  });

  it("fetches backlinks, writes one artifacts row, and records usage", async () => {
    const mockBacklinks: BacklinkItem[] = [
      {
        urlFrom: "https://site.com",
        urlTo: "https://example.com",
        anchor: "Example",
        dofollow: true,
        firstSeen: "2023-01-01",
        lastSeen: "2023-01-02",
        domainFromRank: 10,
        backlinkSpamScore: 2,
        isNew: true,
        isLost: false,
      },
    ];

    mockDataforseoClient.fetchBacklinksList.mockResolvedValueOnce({
      data: mockBacklinks,
      costUsd: 0.05,
    });

    const result = await step.run(ctx, input);

    expect(result).toEqual({ artifactId: "art_123", costUsd: 0.05 });

    expect(mockDataforseoClient.fetchBacklinksList).toHaveBeenCalledWith("example.com", 50);

    expect(mockUsage.record).toHaveBeenCalledWith("dataforseo", 0.05);

    expect(mockDb.insertInto).toHaveBeenCalledWith("artifacts");

    // check what was passed to .values()
    const valuesCall = mockDb.values.mock.calls[0][0];

    expect(valuesCall).toMatchObject({
      tenant_id: "tenant_1",
      run_id: "run_1",
      kind: "backlink_list",
    });

    expect(valuesCall.period_start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(valuesCall.period_end).toBe(valuesCall.period_start);

    const parsedRef = JSON.parse(valuesCall.storage_ref);
    expect(parsedRef.target).toBe("example.com");
    expect(parsedRef.items).toEqual(mockBacklinks);
    expect(parsedRef.fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    // a client that does not say it is live is treated as sample data
    expect(parsedRef.sample).toBe(true);
  });

  it.each([[true, true], [false, false], [undefined, true]])("records sample=%s -> %s only when DataForSEO is confirmed live", async (sandbox, expected) => {
    mockDataforseoClient.fetchBacklinksList.mockResolvedValueOnce({ data: [], costUsd: 0 });
    mockDb.values.mockClear();
    await step.run({ ...ctx, clients: { dataforseo: { ...mockDataforseoClient, sandbox } as any } }, input);
    expect(JSON.parse(mockDb.values.mock.calls[0][0].storage_ref).sample).toBe(expected);
  });
});
