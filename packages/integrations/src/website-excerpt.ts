import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { validateDnsAndIp } from "./crawler.js";

const MAX_EXCERPT_LINES = 200;
const JINA_TIMEOUT_MS = 30_000;
const DIRECT_TIMEOUT_MS = 15_000;

// A realistic desktop-browser UA.
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export async function getWebsiteExcerpt(url: string, fetchFn: typeof fetch = fetch): Promise<string> {
  if (!url) {
    return "";
  }

  const cleanUrl = url.startsWith("http") ? url : `https://${url}`;

  // Validate the target domain to prevent SSRF against internal/metadata IP ranges
  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      console.warn(`[website-excerpt] unsupported protocol for ${cleanUrl}`);
      return "";
    }
    const isValid = await validateDnsAndIp(parsed.hostname);
    if (!isValid) {
      console.warn(`[website-excerpt] url resolved to a private/reserved address, refusing to fetch: ${cleanUrl}`);
      return "";
    }
  } catch (error) {
    console.warn(`[website-excerpt] url validation failed for ${cleanUrl}`, error);
    return "";
  }

  const sources = [
    { name: "jina", fetch: () => fromJina(cleanUrl, fetchFn) },
    { name: "readability", fetch: () => fromReadability(cleanUrl, fetchFn) },
  ];

  for (const source of sources) {
    try {
      const content = await source.fetch();
      if (content) {
        return toExcerpt(content);
      }
      console.warn(`[website-excerpt] ${source.name} returned no content for ${cleanUrl}`);
    } catch (error) {
      console.warn(`[website-excerpt] ${source.name} failed for ${cleanUrl}:`, error);
    }
  }

  console.error(`[website-excerpt] all sources failed for ${cleanUrl}`);
  return "";
}

async function fromJina(url: string, fetchFn: typeof fetch): Promise<string | null> {
  const headers: Record<string, string> = { "User-Agent": BROWSER_UA };
  const apiKey = process.env.JINA_API_KEY;
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetchFn(`https://r.jina.ai/${url}`, {
    headers,
    signal: AbortSignal.timeout(JINA_TIMEOUT_MS),
  });

  if (!response.ok) {
    return null;
  }
  const content = (await response.text()).trim();
  return content || null;
}

const MAX_REDIRECTS = 5;

/**
 * Fetches directly with manual redirect handling, re-validating each hop's
 * resolved IP so a redirect can't be used to reach a private/internal address
 * after the initial URL already passed validateDnsAndIp. Mirrors the same
 * per-hop check crawler.ts's fetchWithSsrfValidation uses for exactly this reason.
 */
async function fetchDirectSafe(startUrl: string, fetchFn: typeof fetch): Promise<Response | null> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const parsed = new URL(currentUrl);
    if (!(await validateDnsAndIp(parsed.hostname))) {
      return null;
    }

    const response = await fetchFn(currentUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(DIRECT_TIMEOUT_MS),
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) return null;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return response;
  }
  return null;
}

async function fromReadability(url: string, fetchFn: typeof fetch): Promise<string | null> {
  const response = await fetchDirectSafe(url, fetchFn);
  if (!response || !response.ok) {
    return null;
  }
  if (!(response.headers.get("content-type") ?? "").includes("html")) {
    return null;
  }
  const html = await response.text();
  if (!html.trim()) {
    return null;
  }
  const { document } = parseHTML(html);
  const article = new Readability(document).parse();
  const text = article?.textContent?.trim();
  if (text) {
    return text;
  }

  return document.body?.textContent?.trim() || null;
}

function toExcerpt(content: string): string {
  return content.split("\n").slice(0, MAX_EXCERPT_LINES).join("\n");
}
