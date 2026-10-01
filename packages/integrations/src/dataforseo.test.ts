import { describe, it, expect, vi } from "vitest";
import { createDataforseoClient } from "./dataforseo.js";
import { RateLimiter } from "./rate-limiter.js";

describe("DataforseoClient", () => {
  const mockLimiter = {
    acquire: vi.fn().mockResolvedValue(undefined),
    tryAcquire: vi.fn().mockReturnValue(true),
    msUntilNextToken: vi.fn().mockReturnValue(0),
  } as unknown as RateLimiter;

  it("throws on non-ok HTTP response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: vi.fn().mockResolvedValue("Bad Request")
    });

    const client = createDataforseoClient("login", "password", mockLimiter, fetchFn as any);

    await expect(client.postSerpTask("seo", 2840, "en")).rejects.toThrow(
      "DataForSEO API failed at /serp/google/organic/task_post (400): Bad Request"
    );
  });

  it("postSerpTask makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{ id: "task_123", cost: 0.0012 }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.postSerpTask("keyword", 2840, "en");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/serp/google/organic/task_post",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Authorization": `Basic ${Buffer.from("user:pass").toString("base64")}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify([{ keyword: "keyword", location_code: 2840, language_code: "en" }])
      })
    );

    expect(result.data).toBe("task_123");
    expect(result.costUsd).toBe(0.0012);
  });

  it("isSerpTaskReady makes correct GET request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [
          {
            result: [{ id: "task_123" }, { id: "task_abc" }]
          }
        ],
        cost: 0
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.isSerpTaskReady("task_abc");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/serp/google/tasks_ready",
      expect.objectContaining({
        method: "GET",
        headers: {
          "Authorization": `Basic ${Buffer.from("user:pass").toString("base64")}`,
        },
        body: undefined
      })
    );

    expect(result.data).toBe(true);
    expect(result.costUsd).toBe(0); // Cost missing from tasks array
  });

  it("getSerpResult makes correct GET request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.003,
          result: [{
            items: [
              {
                type: "organic",
                rank_group: 1,
                rank_absolute: 1,
                domain: "example.com",
                title: "Example",
                url: "https://example.com",
                description: "Description"
              },
              { type: "ads" }
            ]
          }]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.getSerpResult("task_abc");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/serp/google/organic/task_get/advanced/task_abc",
      expect.objectContaining({
        method: "GET"
      })
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toEqual({
      rankGroup: 1,
      rankAbsolute: 1,
      domain: "example.com",
      title: "Example",
      url: "https://example.com",
      description: "Description"
    });
    expect(result.costUsd).toBe(0.003);
  });

  it("fetchBacklinksSummary makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.0015,
          result: [{
            rank: 99,
            backlinks: 1000,
            backlinks_spam_score: 5,
            referring_domains: 50
          }]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.fetchBacklinksSummary("example.com");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/backlinks/summary/live",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{ target: "example.com" }])
      })
    );

    expect(result.data).toEqual({
      rank: 99,
      backlinks: 1000,
      backlinksSpamScore: 5,
      referringDomains: 50
    });
    expect(result.costUsd).toBe(0.0015);
  });

  it("fetchBacklinksList makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.005,
          result: [{
            items: [
              {
                url_from: "https://example.com/page",
                url_to: "https://mysite.com",
                anchor: "My Site",
                dofollow: true,
                first_seen: "2023-01-01 00:00:00",
                last_seen: "2023-01-02 00:00:00",
                domain_from_rank: 500,
                backlink_spam_score: 1,
                is_new: false,
                is_lost: false
              },
              {
                url_from: "https://spam.com",
                url_to: "https://mysite.com",
                // missing optional fields to test defaults
              }
            ]
          }]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.fetchBacklinksList("mysite.com", 200);

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/backlinks/backlinks/live",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{
          target: "mysite.com",
          limit: 200,
          backlinks_status_type: "live",
          mode: "as_is"
        }])
      })
    );

    expect(result.data).toHaveLength(2);
    expect(result.data[0]).toEqual({
      urlFrom: "https://example.com/page",
      urlTo: "https://mysite.com",
      anchor: "My Site",
      dofollow: true,
      firstSeen: "2023-01-01 00:00:00",
      lastSeen: "2023-01-02 00:00:00",
      domainFromRank: 500,
      backlinkSpamScore: 1,
      isNew: false,
      isLost: false
    });
    expect(result.data[1]).toEqual({
      urlFrom: "https://spam.com",
      urlTo: "https://mysite.com",
      anchor: null,
      dofollow: false,
      firstSeen: null,
      lastSeen: null,
      domainFromRank: null,
      backlinkSpamScore: null,
      isNew: false,
      isLost: false
    });
    expect(result.costUsd).toBe(0.005);
  });

  it("fetchBulkSpamScores makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.004,
          result: [{
            items: [
              { target: "example.com", spam_score: 10 },
              { target: "test.com", spam_score: 20 }
            ]
          }]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.fetchBulkSpamScores(["example.com", "test.com"]);

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/backlinks/bulk_spam_score/live",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{ targets: ["example.com", "test.com"] }])
      })
    );

    expect(result.data).toEqual({
      "example.com": 10,
      "test.com": 20
    });
    expect(result.costUsd).toBe(0.004);
  });

  it("fetchKeywordSearchVolume makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.002,
          result: [
            { keyword: "seo", search_volume: 5000, competition: "high", cpc: 2.5 }
          ]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.fetchKeywordSearchVolume(["seo"], 2840, "en");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{ keywords: ["seo"], location_code: 2840, language_code: "en" }])
      })
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toEqual({
      keyword: "seo",
      searchVolume: 5000,
      competition: "high",
      cpc: 2.5
    });
    expect(result.costUsd).toBe(0.002);
  });

  it("fetchBacklinkGap makes correct POST request and maps response", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        tasks: [{
          cost: 0.01,
          result: [{
            items: [
              {
                domain_intersection: {
                  "1": {
                    type: "backlinks_domain_intersection",
                    target: "www.xroxy.com",
                    rank: 113,
                    backlinks: 547189,
                    referring_domains: 1
                  },
                  "2": {
                    type: "backlinks_domain_intersection",
                    target: "www.xroxy.com",
                    rank: 0,
                    backlinks: 87,
                    referring_domains: 1
                  }
                },
                target_intersection: {
                  "1": 5,
                  "2": 12
                }
              }
            ]
          }]
        }]
      })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any);
    const result = await client.fetchBacklinkGap(["comp1.com", "comp2.com"], ["mytenant.com"], 100);

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.dataforseo.com/v3/backlinks/domain_intersection/live",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{
          targets: { "1": "comp1.com", "2": "comp2.com" },
          exclude_targets: ["mytenant.com"],
          limit: 100
        }])
      })
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toEqual({
      domain: "www.xroxy.com",
      rank: 113,
      backlinks: 547189,
      referringDomains: 1,
      targetIntersection: { "1": 5, "2": 12 }
    });
    expect(result.costUsd).toBe(0.01);
  });

  it("uses a sandbox baseUrl when provided, for real integration testing against sandbox.dataforseo.com", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ tasks: [{ id: "sandbox_task", cost: 0 }] })
    });

    const client = createDataforseoClient("user", "pass", mockLimiter, fetchFn as any, "https://sandbox.dataforseo.com/v3");
    await client.postSerpTask("seo", 2840, "en");

    expect(fetchFn).toHaveBeenCalledWith(
      "https://sandbox.dataforseo.com/v3/serp/google/organic/task_post",
      expect.anything()
    );
  });
});
