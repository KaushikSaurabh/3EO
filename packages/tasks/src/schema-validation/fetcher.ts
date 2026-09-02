import type { HtmlFetcher } from "../types.js";

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5MB

export function isPrivateHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === "localhost" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".localhost") ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "0.0.0.0"
  ) {
    return true;
  }

  // IPv4 CIDR checks for private/loopback/link-local ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const [, p1, p2] = ipv4Match.map(Number);
    if (p1 === 127) return true; // loopback
    if (p1 === 10) return true; // 10.0.0.0/8
    if (p1 === 172 && p2 !== undefined && p2 >= 16 && p2 <= 31) return true; // 172.16.0.0/12
    if (p1 === 192 && p2 === 168) return true; // 192.168.0.0/16
    if (p1 === 169 && p2 === 254) return true; // 169.254.0.0/16 (link-local)
    if (p1 === 0) return true;
  }

  return false;
}

export class SafeHtmlFetcher implements HtmlFetcher {
  private timeoutMs: number;

  constructor(options?: { timeoutMs?: number }) {
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async fetchHtml(urlStr: string): Promise<string> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(urlStr);
    } catch {
      throw new Error(`Invalid URL provided to fetchHtml: '${urlStr}'`);
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error(`Forbidden URL protocol '${parsedUrl.protocol}'. Only http: and https: are allowed.`);
    }

    if (isPrivateHostname(parsedUrl.hostname)) {
      throw new Error(`Forbidden target host '${parsedUrl.hostname}' (private or loopback network blocked).`);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(parsedUrl.href, {
        signal: controller.signal,
        headers: {
          "User-Agent": "3EO-SEO-Validator/1.0 (+https://3eo.ai/bot)",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP fetch failed with status ${response.status} for URL ${urlStr}`);
      }

      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("text/html") && !contentType.toLowerCase().includes("xml") && !contentType.toLowerCase().includes("text/plain")) {
        // Warn / allow if empty or text
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const text = await response.text();
        return text;
      }

      let totalBytes = 0;
      const chunks: Uint8Array[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            reader.cancel("Response body size limit exceeded");
            throw new Error(`Response size exceeded maximum limit of ${MAX_RESPONSE_BYTES} bytes`);
          }
          chunks.push(value);
        }
      }

      const totalBuffer = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        totalBuffer.set(chunk, offset);
        offset += chunk.length;
      }

      const decoder = new TextDecoder("utf-8");
      return decoder.decode(totalBuffer);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Request timed out after ${this.timeoutMs}ms for URL ${urlStr}`);
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
