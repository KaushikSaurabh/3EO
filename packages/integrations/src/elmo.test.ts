import { describe, it, expect, vi } from "vitest";
import { createElmoClient, ElmoApiError } from "./elmo.js";

describe("createElmoClient", () => {
  it("fetches brand analytics with correct headers and date range", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ brandId: "test-brand" })
    });

    const client = createElmoClient({ apiKey: "elmo_test_key", baseUrl: "https://elmo.internal/api/v1" }, fetchMock);
    
    // freeze time for test
    vi.useFakeTimers();
    const now = new Date("2026-09-12T12:00:00.000Z");
    vi.setSystemTime(now);

    const result = await client.getBrandAnalytics("test-brand");
    
    expect(result).toEqual({ brandId: "test-brand" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    
    const callUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(callUrl.origin).toBe("https://elmo.internal");
    expect(callUrl.pathname).toBe("/api/v1/brands/test-brand/analytics");
    expect(callUrl.searchParams.get("end")).toBe(now.toISOString());
    
    const startExpected = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    expect(callUrl.searchParams.get("start")).toBe(startExpected);
    
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      "Authorization": "Bearer elmo_test_key",
      "Accept": "application/json"
    });

    vi.useRealTimers();
  });

  it("throws ElmoApiError with real status and body on HTTP error", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ error: "ForbiddenError", message: "Missing scope", code: "insufficient_scope" })
    });

    const client = createElmoClient({ apiKey: "elmo_test_key", baseUrl: "https://elmo.internal/api/v1" }, fetchMock);

    await expect(client.getBrandAnalytics("test-brand")).rejects.toThrowError(ElmoApiError);
    await expect(client.getBrandAnalytics("test-brand")).rejects.toThrowError("Elmo API failed (403): Missing scope");
    
    try {
      await client.getBrandAnalytics("test-brand");
    } catch (e: any) {
      expect(e).toBeInstanceOf(ElmoApiError);
      expect(e.status).toBe(403);
      expect(e.code).toBe("insufficient_scope");
      expect(e.body).toEqual({ error: "ForbiddenError", message: "Missing scope", code: "insufficient_scope" });
    }
  });
});
