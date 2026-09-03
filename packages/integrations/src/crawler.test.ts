import { describe, test, expect, vi } from "vitest";
import {
  createCrawlerClient,
  isPrivateIp,
  validateDnsAndIp,
  isSameOrigin,
} from "./crawler.js";
import { RateLimiter } from "./rate-limiter.js";

describe("crawler security & helper functions", () => {
  test("isPrivateIp accurately identifies internal and reserved IP addresses", () => {
    // IPv4 private/reserved
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("10.0.0.1")).toBe(true);
    expect(isPrivateIp("172.16.0.1")).toBe(true);
    expect(isPrivateIp("192.168.1.100")).toBe(true);
    expect(isPrivateIp("169.254.169.254")).toBe(true); // Cloud metadata
    expect(isPrivateIp("0.0.0.0")).toBe(true);
    expect(isPrivateIp("224.0.0.1")).toBe(true);

    // IPv6 private/reserved
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("::")).toBe(true);
    expect(isPrivateIp("fc00::1")).toBe(true);
    expect(isPrivateIp("fe80::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);

    // Public IPs
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("93.184.216.34")).toBe(false);
    expect(isPrivateIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
    expect(isPrivateIp("::ffff:93.184.216.34")).toBe(false);
  });

  test("validateDnsAndIp blocks hostnames resolving to private IPs", async () => {
    const fakeResolver = async (host: string) => {
      if (host === "internal.local") return ["10.0.0.5"];
      if (host === "metadata.local") return ["169.254.169.254"];
      if (host === "example.com") return ["93.184.216.34"];
      return [];
    };

    expect(await validateDnsAndIp("internal.local", fakeResolver)).toBe(false);
    expect(await validateDnsAndIp("metadata.local", fakeResolver)).toBe(false);
    expect(await validateDnsAndIp("example.com", fakeResolver)).toBe(true);
  });

  test("isSameOrigin strictly enforces scheme, host, and port matching", () => {
    expect(isSameOrigin("https://example.com/about", "https://example.com")).toBe(true);
    expect(isSameOrigin("https://example.com:8080/page", "https://example.com:8080")).toBe(true);

    expect(isSameOrigin("http://example.com/about", "https://example.com")).toBe(false);
    expect(isSameOrigin("https://sub.example.com", "https://example.com")).toBe(false);
    expect(isSameOrigin("https://attacker.com", "https://example.com")).toBe(false);
  });
});

describe("createCrawlerClient integration unit tests", () => {
  const publicDnsResolver = async (_host: string) => ["93.184.216.34"];

  test("crawls site pages, extracts links and image alt attributes correctly", async () => {
    const mockResponses: Record<string, { status: number; body: string }> = {
      "https://example.com/robots.txt": {
        status: 200,
        body: "User-agent: *\nAllow: /",
      },
      "https://example.com/": {
        status: 200,
        body: `
          <html>
            <body>
              <a href="/about">About Us</a>
              <a href="https://example.com/contact">Contact</a>
              <a href="https://external.com">External Site</a>
              <img src="/logo.png" alt="Company Logo" />
              <img src="/banner.png" alt="" />
              <img src="/icon.png" />
            </body>
          </html>
        `,
      },
      "https://example.com/about": {
        status: 200,
        body: `<html><body><h1>About</h1><a href="/">Home</a></body></html>`,
      },
      "https://example.com/contact": {
        status: 200,
        body: `<html><body><h1>Contact</h1></body></html>`,
      },
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      const resp = mockResponses[urlStr];
      if (resp) {
        return new Response(resp.body, { status: resp.status });
      }
      return new Response("Not Found", { status: 404 });
    });

    const limiter = new RateLimiter(10, 10);
    const acquireSpy = vi.spyOn(limiter, "acquire");

    const client = createCrawlerClient(limiter, mockFetch as unknown as typeof fetch, publicDnsResolver);
    const result = await client.crawl("https://example.com/");

    expect(result.startUrl).toBe("https://example.com/");
    expect(result.totalCrawled).toBe(3);
    expect(acquireSpy).toHaveBeenCalled();

    const homePage = result.pages.find((p) => p.url === "https://example.com/");
    expect(homePage).toBeDefined();
    expect(homePage?.statusCode).toBe(200);
    expect(homePage?.internalLinks).toEqual([
      "https://example.com/about",
      "https://example.com/contact",
    ]);

    expect(homePage?.images).toEqual([
      { src: "/logo.png", alt: "Company Logo", status: "present" },
      { src: "/banner.png", alt: "", status: "empty" },
      { src: "/icon.png", alt: null, status: "missing" },
    ]);
  });

  test("respects robots.txt Disallow rules and tracks blocked count", async () => {
    const mockResponses: Record<string, { status: number; body: string }> = {
      "https://example.com/robots.txt": {
        status: 200,
        body: "User-agent: *\nDisallow: /private\nDisallow: /admin",
      },
      "https://example.com/": {
        status: 200,
        body: `
          <html>
            <body>
              <a href="/public">Public Page</a>
              <a href="/private">Private Page</a>
              <a href="/admin/dashboard">Admin Page</a>
            </body>
          </html>
        `,
      },
      "https://example.com/public": {
        status: 200,
        body: `<html><body>Public Content</body></html>`,
      },
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const resp = mockResponses[url.toString()];
      if (resp) return new Response(resp.body, { status: resp.status });
      return new Response("Not Found", { status: 404 });
    });

    const client = createCrawlerClient(new RateLimiter(10, 10), mockFetch as unknown as typeof fetch, publicDnsResolver);
    const result = await client.crawl("https://example.com/");

    expect(result.totalCrawled).toBe(2); // Home & Public
    expect(result.robotsTxtBlockedCount).toBe(2); // /private and /admin/dashboard
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://example.com/",
      "https://example.com/public",
    ]);
  });

  test("blocks malicious redirects on robots.txt and falls back safely", async () => {
    const mockResponses: Record<string, { status: number; headers?: Record<string, string>; body?: string }> = {
      "https://example.com/robots.txt": {
        status: 302,
        headers: { Location: "http://169.254.169.254/latest/meta-data/" },
      },
      "https://example.com/": {
        status: 200,
        body: `<html><body><a href="/about">About</a></body></html>`,
      },
      "https://example.com/about": {
        status: 200,
        body: `<html><body>About</body></html>`,
      },
    };

    const fakeResolver = async (host: string) => {
      if (host === "example.com") return ["93.184.216.34"];
      return ["169.254.169.254"];
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const resp = mockResponses[url.toString()];
      if (resp) {
        return new Response(resp.body ?? "", {
          status: resp.status,
          headers: resp.headers,
        });
      }
      return new Response("Not Found", { status: 404 });
    });

    const client = createCrawlerClient(new RateLimiter(10, 10), mockFetch as unknown as typeof fetch, fakeResolver);
    const result = await client.crawl("https://example.com/");

    // The malicious robots.txt redirect is blocked safely, falling back to no robots rules without making requests to the metadata IP
    expect(result.totalCrawled).toBe(2);
    expect(result.pages.map((p) => p.url)).toEqual([
      "https://example.com/",
      "https://example.com/about",
    ]);
  });

  test("prevents SSRF attacks and handles redirect hop re-validation", async () => {
    const mockResponses: Record<string, { status: number; headers?: Record<string, string>; body?: string }> = {
      "https://example.com/robots.txt": { status: 200, body: "" },
      "https://example.com/": {
        status: 200,
        body: `
          <html>
            <body>
              <a href="/safe-redirect">Safe Redirect</a>
              <a href="/bad-redirect">Bad Redirect</a>
            </body>
          </html>
        `,
      },
      "https://example.com/safe-redirect": {
        status: 302,
        headers: { Location: "https://example.com/destination" },
      },
      "https://example.com/destination": {
        status: 200,
        body: `<html><body>Destination</body></html>`,
      },
      "https://example.com/bad-redirect": {
        status: 302,
        headers: { Location: "http://169.254.169.254/latest/meta-data/" },
      },
    };

    const fakeResolver = async (host: string) => {
      if (host === "example.com") return ["93.184.216.34"];
      return ["169.254.169.254"];
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const resp = mockResponses[url.toString()];
      if (resp) {
        return new Response(resp.body ?? "", {
          status: resp.status,
          headers: resp.headers,
        });
      }
      return new Response("Not Found", { status: 404 });
    });

    const client = createCrawlerClient(new RateLimiter(10, 10), mockFetch as unknown as typeof fetch, fakeResolver);
    const result = await client.crawl("https://example.com/");

    // /bad-redirect redirects to 169.254.169.254 which is same-origin false AND private IP, so fetch fails and returns statusCode 0
    const badRedirectPage = result.pages.find((p) => p.url === "https://example.com/bad-redirect");
    expect(badRedirectPage?.statusCode).toBe(0);

    const safeDestination = result.pages.find((p) => p.url === "https://example.com/destination");
    expect(safeDestination?.statusCode).toBe(200);
  });

  test("enforces maxPages and maxDepth limits", async () => {
    const mockResponses: Record<string, string> = {
      "https://example.com/robots.txt": "",
      "https://example.com/": `<a href="/l1-a">L1 A</a><a href="/l1-b">L1 B</a>`,
      "https://example.com/l1-a": `<a href="/l2-a">L2 A</a>`,
      "https://example.com/l1-b": `<a href="/l2-b">L2 B</a>`,
      "https://example.com/l2-a": `<a href="/l3-a">L3 A</a>`,
      "https://example.com/l2-b": ``,
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const body = mockResponses[url.toString()];
      if (body !== undefined) return new Response(body, { status: 200 });
      return new Response("Not Found", { status: 404 });
    });

    const client = createCrawlerClient(new RateLimiter(10, 10), mockFetch as unknown as typeof fetch, publicDnsResolver);

    // Max 2 pages
    const resultMaxPages = await client.crawl("https://example.com/", { maxPages: 2 });
    expect(resultMaxPages.totalCrawled).toBe(2);

    // Max depth 1 (startUrl = depth 0, l1 pages = depth 1)
    const resultMaxDepth = await client.crawl("https://example.com/", { maxDepth: 1 });
    expect(resultMaxDepth.pages.map((p) => p.url)).toEqual([
      "https://example.com/",
      "https://example.com/l1-a",
      "https://example.com/l1-b",
    ]);
  });

  test("records non-200 HTTP response codes in result", async () => {
    const mockResponses: Record<string, { status: number; body: string }> = {
      "https://example.com/robots.txt": { status: 200, body: "" },
      "https://example.com/": {
        status: 200,
        body: `<a href="/broken">Broken Link</a>`,
      },
      "https://example.com/broken": {
        status: 404,
        body: `<html><body>404 Not Found</body></html>`,
      },
    };

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const resp = mockResponses[url.toString()];
      if (resp) return new Response(resp.body, { status: resp.status });
      return new Response("Not Found", { status: 404 });
    });

    const client = createCrawlerClient(new RateLimiter(10, 10), mockFetch as unknown as typeof fetch, publicDnsResolver);
    const result = await client.crawl("https://example.com/");

    expect(result.totalCrawled).toBe(2);
    const brokenPage = result.pages.find((p) => p.url === "https://example.com/broken");
    expect(brokenPage?.statusCode).toBe(404);
    expect(brokenPage?.internalLinks).toEqual([]);
    expect(brokenPage?.images).toEqual([]);
  });
});
