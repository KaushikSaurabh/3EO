import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { validateDnsAndIp } from "./crawler.js";

// Real source text for the article writer, without a search engine: the brand names the sites it trusts
// (for example the exam body's own domain), and for a topic this finds the pages on those sites that talk about
// it (sitemap first, home page links as a fallback) and returns their text. The writer may then state facts only
// from this text, and code checks that it did.
//
// ponytail: HTML pages only (an official notice that exists only as a PDF is skipped), and relevance is word
// overlap with the page address or link text, not a search index. Add PDF text and a real search API if a brand's
// sources turn out to be mostly PDFs or too deep to find by address.

export interface SourcePage { url: string; text: string }
export interface FindSourcesOptions {
  domains: string[];
  topic: string;
  fetchFn?: typeof fetch;
  /** For tests: resolves a host to IPs so no real DNS is needed. */
  dnsResolver?: (host: string) => Promise<string[]>;
  maxPages?: number;
  perDomain?: number;
}

const UA = "3EO-source-reader/1.0 (reads public pages on sites a brand lists as trusted, to ground articles)";
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;
const MAX_HTML_CHARS = 2_000_000;
const MAX_TEXT_CHARS = 6_000;
const MIN_TEXT_CHARS = 400;
const MAX_CANDIDATES = 20_000;
const SKIP_EXT = /\.(?:pdf|jpe?g|png|gif|svg|webp|avif|zip|docx?|xlsx?|pptx?|mp[34]|xml|css|js)(?:$|\?)/i;
const STOP = new Set(["the", "and", "for", "are", "what", "how", "why", "when", "who", "does", "with", "from", "that", "this", "your", "you", "can", "will", "all", "about", "into", "have", "has", "was", "not", "any", "new", "our"]);

export function normalizeDomainList(raw: string[]): string[] {
  const out = new Set<string>();
  for (const item of raw) {
    const host = item.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0] ?? "";
    if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) && host.length <= 120) out.add(host);
  }
  return [...out];
}

const hostAllowed = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));

export function topicTokens(topic: string): string[] {
  return [...new Set((topic.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length >= 3 && !STOP.has(t)))];
}

export function scoreLabel(label: string, tokens: string[]): number {
  const l = label.toLowerCase();
  return tokens.reduce((n, t) => n + (l.includes(t) ? 1 : 0), 0);
}

/** GET that never leaves the trusted domains, even through redirects, and never reaches a private address. */
async function safeGet(url: string, domains: string[], fetchFn: typeof fetch, dns?: (host: string) => Promise<string[]>): Promise<{ res: Response; finalUrl: string } | null> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try { parsed = new URL(current); } catch { return null; }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!hostAllowed(parsed.hostname.toLowerCase(), domains)) return null;
    if (!(await validateDnsAndIp(parsed.hostname, dns))) return null;
    let res: Response;
    try {
      res = await fetchFn(current, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch { return null; }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      try { current = new URL(loc, current).toString(); } catch { return null; }
      continue;
    }
    return res.ok ? { res, finalUrl: current } : null;
  }
  return null;
}

const text = async (res: Response) => (await res.text()).slice(0, MAX_HTML_CHARS);
const decodeXml = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
const pathWords = (url: string) => { try { return decodeURIComponent(new URL(url).pathname).replace(/[^a-zA-Z0-9]+/g, " "); } catch { return ""; } };

async function listCandidates(domain: string, domains: string[], fetchFn: typeof fetch, dns?: (host: string) => Promise<string[]>): Promise<Array<{ url: string; label: string }>> {
  const locsOf = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decodeXml(m[1]!));
  const urls: string[] = [];
  const first = await safeGet(`https://${domain}/sitemap.xml`, domains, fetchFn, dns);
  if (first) {
    const xml = await text(first.res);
    const locs = locsOf(xml);
    if (xml.includes("<sitemapindex")) {
      for (const child of locs.filter((l) => /\.xml(?:$|\?)/i.test(l)).slice(0, 3)) {
        const r = await safeGet(child, domains, fetchFn, dns);
        if (r) urls.push(...locsOf(await text(r.res)));
        if (urls.length > MAX_CANDIDATES) break;
      }
    } else urls.push(...locs);
  }
  if (urls.length > 0) return urls.slice(0, MAX_CANDIDATES).map((url) => ({ url, label: pathWords(url) }));

  // No usable sitemap: read the links on the home page.
  const home = await safeGet(`https://${domain}/`, domains, fetchFn, dns);
  if (!home) return [];
  const { document } = parseHTML(await text(home.res));
  const out: Array<{ url: string; label: string }> = [];
  for (const a of Array.from(document.querySelectorAll("a[href]")).slice(0, 2000)) {
    try { const url = new URL(a.getAttribute("href") ?? "", home.finalUrl).toString(); out.push({ url, label: `${pathWords(url)} ${a.textContent ?? ""}` }); } catch { /* bad link */ }
  }
  return out;
}

function pageText(html: string): string {
  const { document } = parseHTML(html);
  const article = new Readability(document).parse();
  const body = (article?.textContent ?? document.body?.textContent ?? "").replace(/\s+/g, " ").trim();
  return body.slice(0, MAX_TEXT_CHARS);
}

export async function findTrustedSources(opts: FindSourcesOptions): Promise<{ pages: SourcePage[]; tried: number }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const domains = normalizeDomainList(opts.domains).slice(0, 5);
  const tokens = topicTokens(opts.topic);
  const maxPages = opts.maxPages ?? 4;
  const perDomain = opts.perDomain ?? 2;
  if (domains.length === 0 || tokens.length === 0) return { pages: [], tried: 0 };

  const ranked: Array<{ url: string; domain: string; score: number }> = [];
  for (const domain of domains) {
    try {
      const seen = new Set<string>();
      // a #fragment is the same page: drop it so one page is not read twice
      const scored = (await listCandidates(domain, domains, fetchFn, opts.dnsResolver)).map((c) => ({ ...c, url: c.url.split("#")[0]! }))
        .filter((c) => !SKIP_EXT.test(c.url) && hostAllowed(safeHost(c.url), domains) && !seen.has(c.url) && (seen.add(c.url), true))
        .map((c) => ({ url: c.url, domain, score: scoreLabel(c.label, tokens) }))
        .filter((c) => c.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, perDomain * 3);
      ranked.push(...scored);
    } catch { /* one unreachable site never stops the others */ }
  }
  ranked.sort((a, b) => b.score - a.score);

  const pages: SourcePage[] = [];
  const perCount = new Map<string, number>();
  let tried = 0;
  for (const c of ranked) {
    if (pages.length >= maxPages) break;
    if ((perCount.get(c.domain) ?? 0) >= perDomain) continue;
    tried++;
    const got = await safeGet(c.url, domains, fetchFn, opts.dnsResolver);
    if (!got || !(got.res.headers.get("content-type") ?? "").includes("html")) continue;
    let body = "";
    try { body = pageText(await text(got.res)); } catch { continue; }
    // the page itself must talk about the topic, not just have a matching address
    if (body.length < MIN_TEXT_CHARS || scoreLabel(body, tokens) < Math.min(2, tokens.length)) continue;
    pages.push({ url: got.finalUrl, text: body });
    perCount.set(c.domain, (perCount.get(c.domain) ?? 0) + 1);
  }
  return { pages, tried };
}

function safeHost(url: string): string { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } }

/**
 * "Official" = government, regulator, public university or intergovernmental. These are the only domains the app adopts
 * as trusted sources by itself; anything else is only ever suggested to a person.
 * ponytail: a fixed list, not a pattern. A country this misses is simply treated as "other" (safe); add its suffix here after checking its registry reserves the label.
 */
// Bare TLDs that only governments, militaries, accredited US colleges and treaty bodies can register.
const OFFICIAL_TLDS = new Set(["gov", "mil", "edu", "int"]);
// Country suffixes where the government/education label directly under the country code is reserved by the registry.
// A bare .ac or .nic is NOT here on purpose: .ac is Ascension Island's open domain, and anyone can register evil.ac.
const OFFICIAL_SECOND_LEVEL: Record<string, string[]> = {
  in: ["gov", "ac", "nic", "edu", "mil"], uk: ["gov", "ac", "mod", "nhs"], au: ["gov", "edu"], nz: ["govt", "ac"],
  za: ["gov", "ac"], sg: ["gov", "edu"], my: ["gov", "edu"], ng: ["gov", "edu"], ke: ["go", "ac"], pk: ["gov", "edu"],
  bd: ["gov", "ac"], lk: ["gov", "ac"], np: ["gov", "edu"], fr: ["gouv"], es: ["gob"], mx: ["gob"], ar: ["gob"], cl: ["gob"], pe: ["gob"],
};
export function isOfficialDomain(domain: string): boolean {
  const labels = domain.toLowerCase().split(".");
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1]!;
  if (OFFICIAL_TLDS.has(tld)) return true;
  return labels.length >= 3 && (OFFICIAL_SECOND_LEVEL[tld] ?? []).includes(labels[labels.length - 2]!);
}

/** True when the domain answers with an HTML page over a public address (a made-up domain does not). */
export async function probeDomain(domain: string, fetchFn: typeof fetch = fetch, dns?: (host: string) => Promise<string[]>): Promise<boolean> {
  const got = await safeGet(`https://${domain}/`, [domain], fetchFn, dns);
  return !!got && (got.res.headers.get("content-type") ?? "").includes("html");
}
