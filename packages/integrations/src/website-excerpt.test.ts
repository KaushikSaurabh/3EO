import { describe, it, expect, vi, beforeEach } from "vitest";
import { getWebsiteExcerpt } from "./website-excerpt.js";
import * as crawler from "./crawler.js";

vi.mock("./crawler.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./crawler.js")>();
  return {
    ...actual,
    validateDnsAndIp: vi.fn(),
  };
});

describe("getWebsiteExcerpt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(crawler.validateDnsAndIp).mockResolvedValue(true);
  });

  it("returns empty string if URL is empty", async () => {
    const fetchFn = vi.fn();
    const result = await getWebsiteExcerpt("", fetchFn as any);
    expect(result).toBe("");
  });

  it("returns empty string if domain is invalid (SSRF protection)", async () => {
    vi.mocked(crawler.validateDnsAndIp).mockResolvedValueOnce(false);
    const fetchFn = vi.fn();
    const result = await getWebsiteExcerpt("http://localhost", fetchFn as any);
    expect(result).toBe("");
  });

  it("returns empty string if protocol is unsupported", async () => {
    const fetchFn = vi.fn();
    const result = await getWebsiteExcerpt("ftp://example.com", fetchFn as any);
    expect(result).toBe("");
  });

  it("tries jina first, falls back to readability", async () => {
    const fetchFn = vi.fn();
    fetchFn.mockResolvedValueOnce({ ok: false }); // Jina fails
    fetchFn.mockResolvedValueOnce({
      ok: true,
      headers: { get: () => "text/html" },
      text: async () => "<html><body><article>Test Article Content</article></body></html>"
    }); // Readability succeeds

    const result = await getWebsiteExcerpt("https://example.com", fetchFn as any);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn).toHaveBeenNthCalledWith(1, "https://r.jina.ai/https://example.com", expect.any(Object));
    expect(fetchFn).toHaveBeenNthCalledWith(2, "https://example.com", expect.any(Object));
    expect(result).toContain("Test Article Content");
  });

  it("refuses to follow a redirect to a private/internal address (SSRF via redirect)", async () => {
    const fetchFn = vi.fn();
    fetchFn.mockResolvedValueOnce({ ok: false }); // Jina fails
    fetchFn.mockResolvedValueOnce({
      ok: false,
      status: 302,
      headers: { get: (h: string) => (h === "location" ? "http://169.254.169.254/latest/meta-data/" : null) },
    }); // Direct fetch redirects to a cloud-metadata address

    // Only the redirect target (private/internal address) is refused.
    vi.mocked(crawler.validateDnsAndIp).mockImplementation(
      async (host: string) => host !== "169.254.169.254"
    );

    const result = await getWebsiteExcerpt("https://example.com", fetchFn as any);

    expect(crawler.validateDnsAndIp).toHaveBeenCalledWith("169.254.169.254");
    // The redirect target must never actually be fetched.
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(result).toBe("");
  });

  it("returns excerpt from jina successfully", async () => {
    const fetchFn = vi.fn();
    fetchFn.mockResolvedValueOnce({
      ok: true,
      text: async () => "Jina Excerpt\nLine 2"
    });

    const result = await getWebsiteExcerpt("https://example.com", fetchFn as any);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith("https://r.jina.ai/https://example.com", expect.any(Object));
    expect(result).toBe("Jina Excerpt\nLine 2");
  });
});
