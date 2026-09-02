import { XMLParser } from "fast-xml-parser";

export interface SitemapParseResult {
  isValid: boolean;
  urls: string[];
  error?: string;
}

export function parseSitemapXml(xmlContent: string): SitemapParseResult {
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseAttributeValue: false,
    });
    const parsed = parser.parse(xmlContent);

    if (!parsed) {
      return { isValid: false, urls: [], error: "Empty or invalid XML document" };
    }

    const urls: string[] = [];

    // Check for standard urlset (sitemap)
    if (parsed.urlset && parsed.urlset.url) {
      const urlEntries = Array.isArray(parsed.urlset.url)
        ? parsed.urlset.url
        : [parsed.urlset.url];

      for (const entry of urlEntries) {
        if (entry && typeof entry === "object" && entry.loc) {
          urls.push(String(entry.loc).trim());
        } else if (typeof entry === "string") {
          urls.push(entry.trim());
        }
      }
    } else if (parsed.sitemapindex && parsed.sitemapindex.sitemap) {
      // Handle sitemap index files
      const sitemapEntries = Array.isArray(parsed.sitemapindex.sitemap)
        ? parsed.sitemapindex.sitemap
        : [parsed.sitemapindex.sitemap];

      for (const entry of sitemapEntries) {
        if (entry && typeof entry === "object" && entry.loc) {
          urls.push(String(entry.loc).trim());
        } else if (typeof entry === "string") {
          urls.push(entry.trim());
        }
      }
    } else {
      return {
        isValid: false,
        urls: [],
        error: "Root element is neither <urlset> nor <sitemapindex>",
      };
    }

    return { isValid: true, urls };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { isValid: false, urls: [], error: msg };
  }
}
