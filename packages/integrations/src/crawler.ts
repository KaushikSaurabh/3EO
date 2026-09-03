import net from "node:net";
import dns from "node:dns/promises";
import robotsParser from "robots-parser";
import { RateLimiter } from "./rate-limiter.js";
import * as cheerio from "cheerio";
import type {
  CrawlerClient,
  CrawlResult,
  CrawlingPageResult,
  CrawlOptions,
} from "@3eo/tasks";

/**
 * Validates whether an IP address is private, loopback, link-local,
 * multicast, or otherwise non-routable / reserved.
 */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
      return true;
    }
    const [a, b, c, d] = parts;
    if (a === 0 || a === 127 || a === 10) return true; // 0.0.0.0/8, 127.0.0.0/8, 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (includes cloud metadata 169.254.169.254)
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT 100.64.0.0/10
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return true; // Benchmarking / TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast / Reserved (224.0.0.0/4, 240.0.0.0/4)
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::" || lower === "0:0:0:0:0:0:0:1" || lower === "0:0:0:0:0:0:0:0") {
      return true;
    }
    if (lower.startsWith("::ffff:")) {
      const v4Part = lower.slice(7);
      if (net.isIPv4(v4Part)) return isPrivateIp(v4Part);
    }
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // Unique local fc00::/7
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
      return true; // Link-local fe80::/10
    }
    if (lower.startsWith("ff")) return true; // Multicast ff00::/8
    if (lower.startsWith("2001:db8")) return true; // Documentation 2001:db8::/32
    return false;
  }

  return true; // Any unrecognized IP format is blocked
}

/**
 * Resolves a hostname or IP address via DNS and verifies that no resolved address
 * belongs to private or reserved IP space.
 */
export async function validateDnsAndIp(
  hostname: string,
  dnsResolver: (host: string) => Promise<string[]> = async (host) => {
    if (net.isIP(host)) return [host];
    const records = await dns.lookup(host, { all: true });
    return records.map((r) => r.address);
  }
): Promise<boolean> {
  try {
    if (net.isIP(hostname)) {
      return !isPrivateIp(hostname);
    }
    const ips = await dnsResolver(hostname);
    if (!ips || ips.length === 0) return false;
    for (const ip of ips) {
      if (isPrivateIp(ip)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks if candidateUrl is exact same origin as expectedOrigin.
 * Matches scheme, hostname (case-insensitive), and port.
 */
export function isSameOrigin(candidateUrl: string, expectedOrigin: string): boolean {
  try {
    const candidate = new URL(candidateUrl);
    const expected = new URL(expectedOrigin);
    return candidate.origin.toLowerCase() === expected.origin.toLowerCase();
  } catch {
    return false;
  }
}

export function createCrawlerClient(
  limiter: RateLimiter = new RateLimiter(1, 1),
  fetchFn: typeof fetch = globalThis.fetch,
  dnsResolver?: (host: string) => Promise<string[]>
): CrawlerClient {
  return {
    async crawl(startUrl: string, options?: CrawlOptions): Promise<CrawlResult> {
      let parsedStart: URL;
      try {
        parsedStart = new URL(startUrl);
      } catch {
        throw new Error(`Invalid startUrl: ${startUrl}`);
      }

      if (parsedStart.protocol !== "http:" && parsedStart.protocol !== "https:") {
        throw new Error(`Unsupported protocol for startUrl: ${startUrl}`);
      }

      const expectedOrigin = parsedStart.origin;
      const userAgent = options?.userAgent ?? "3eoBot/1.0 (+https://3eo.app)";

      // Step 1: Pre-flight DNS/IP check on initial startUrl host
      const isStartHostSafe = await validateDnsAndIp(parsedStart.hostname, dnsResolver);
      if (!isStartHostSafe) {
        throw new Error(`SSRF security check failed for startUrl hostname: ${parsedStart.hostname}`);
      }

      // Step 2: Fetch robots.txt with rate-limiting and same-origin + SSRF check
      let robotsTxtBlockedCount = 0;
      let robots: any = null;
      const robotsUrl = `${expectedOrigin}/robots.txt`;

      try {
        await limiter.acquire();
        const robotsRes = await fetchFn(robotsUrl, { headers: { "User-Agent": userAgent } });
        if (robotsRes.ok) {
          const robotsBody = await robotsRes.text();
          const parserFn = typeof robotsParser === "function" ? robotsParser : (robotsParser as any).default;
          robots = parserFn(robotsUrl, robotsBody);
        }
      } catch {
        // If robots.txt fetch fails or is missing, proceed with no robots rules
      }

      const pages: CrawlingPageResult[] = [];
      const visitedUrls = new Set<string>();
      const maxPages = options?.maxPages ?? 100;
      const maxDepth = options?.maxDepth ?? 5;

      const queue: Array<{ url: string; depth: number }> = [{ url: startUrl, depth: 0 }];

      while (queue.length > 0 && pages.length < maxPages) {
        const item = queue.shift()!;
        if (visitedUrls.has(item.url)) continue;
        visitedUrls.add(item.url);

        // 1. Check robots.txt Disallow rule
        if (robots && !robots.isAllowed(item.url, userAgent)) {
          robotsTxtBlockedCount++;
          continue;
        }

        // 2. Same-origin check
        if (!isSameOrigin(item.url, expectedOrigin)) {
          continue;
        }

        // 3. DNS & SSRF private IP verification
        const itemParsed = new URL(item.url);
        const isSafeHost = await validateDnsAndIp(itemParsed.hostname, dnsResolver);
        if (!isSafeHost) {
          continue;
        }

        // 4. Manual fetch with manual redirect handling for per-hop redirect re-validation
        let currentUrl = item.url;
        let redirectHops = 0;
        const maxRedirects = 5;
        let response: Response | null = null;
        let fetchFailed = false;

        while (true) {
          await limiter.acquire();

          let res: Response;
          try {
            res = await fetchFn(currentUrl, {
              headers: { "User-Agent": userAgent },
              redirect: "manual",
            });
          } catch {
            fetchFailed = true;
            break;
          }

          // Check if response is redirect (301, 302, 303, 307, 308)
          if ([301, 302, 303, 307, 308].includes(res.status)) {
            const location = res.headers.get("location");
            if (!location) {
              response = res;
              break;
            }

            let nextUrl: URL;
            try {
              nextUrl = new URL(location, currentUrl);
            } catch {
              fetchFailed = true;
              break;
            }

            // Per-hop redirect re-validation: MUST be same origin
            if (!isSameOrigin(nextUrl.toString(), expectedOrigin)) {
              fetchFailed = true;
              break;
            }

            // Per-hop redirect re-validation: MUST pass DNS & SSRF private IP check
            const isNextHostSafe = await validateDnsAndIp(nextUrl.hostname, dnsResolver);
            if (!isNextHostSafe) {
              fetchFailed = true;
              break;
            }

            redirectHops++;
            if (redirectHops > maxRedirects) {
              fetchFailed = true;
              break;
            }

            currentUrl = nextUrl.toString();
            continue;
          }

          response = res;
          break;
        }

        if (fetchFailed || !response) {
          pages.push({
            url: item.url,
            statusCode: 0,
            internalLinks: [],
            images: [],
          });
          continue;
        }

        // Mark the final target URL as visited after following redirects
        visitedUrls.add(currentUrl);

        const statusCode = response.status;
        const internalLinksSet = new Set<string>();
        const images: CrawlingPageResult["images"] = [];

        if (statusCode >= 200 && statusCode < 300) {
          let html = "";
          try {
            html = await response.text();
          } catch {
            html = "";
          }

          if (html) {
            const $ = cheerio.load(html);

            // Parse internal links
            $("a[href]").each((_, el) => {
              const href = $(el).attr("href");
              if (!href) return;
              try {
                const resolved = new URL(href, currentUrl);
                resolved.hash = "";
                if (isSameOrigin(resolved.toString(), expectedOrigin)) {
                  internalLinksSet.add(resolved.toString());
                }
              } catch {
                // Ignore invalid URL
              }
            });

            // Parse image tags and alt attributes
            $("img").each((_, el) => {
              const src = $(el).attr("src") || "";
              const altAttr = $(el).attr("alt");
              let status: "present" | "missing" | "empty";
              let altValue: string | null = null;

              if (altAttr === undefined) {
                status = "missing";
                altValue = null;
              } else if (altAttr.trim().length === 0) {
                status = "empty";
                altValue = altAttr;
              } else {
                status = "present";
                altValue = altAttr;
              }

              images.push({
                src,
                alt: altValue,
                status,
              });
            });
          }
        }

        pages.push({
          url: currentUrl,
          statusCode,
          internalLinks: Array.from(internalLinksSet),
          images,
        });

        // Enqueue discovered internal links if within maxDepth limit
        if (item.depth < maxDepth) {
          for (const link of internalLinksSet) {
            if (!visitedUrls.has(link)) {
              if (robots && !robots.isAllowed(link, userAgent)) {
                robotsTxtBlockedCount++;
                visitedUrls.add(link);
                continue;
              }
              queue.push({ url: link, depth: item.depth + 1 });
            }
          }
        }
      }

      return {
        startUrl,
        pages,
        totalCrawled: pages.length,
        robotsTxtBlockedCount,
      };
    },
  };
}
