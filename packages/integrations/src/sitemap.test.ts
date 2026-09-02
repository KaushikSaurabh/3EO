import { describe, it, expect } from "vitest";
import { parseSitemapXml } from "./sitemap.js";

describe("parseSitemapXml", () => {
  it("parses valid standard sitemap XML with multiple URLs", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://example.com/</loc>
    <lastmod>2026-09-01</lastmod>
  </url>
  <url>
    <loc>https://example.com/about</loc>
  </url>
</urlset>`;

    const res = parseSitemapXml(xml);
    expect(res.isValid).toBe(true);
    expect(res.urls).toEqual(["https://example.com/", "https://example.com/about"]);
    expect(res.error).toBeUndefined();
  });

  it("parses a single URL entry", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://example.com/single</loc>
  </url>
</urlset>`;

    const res = parseSitemapXml(xml);
    expect(res.isValid).toBe(true);
    expect(res.urls).toEqual(["https://example.com/single"]);
  });

  it("parses a sitemap index file", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>https://example.com/sitemap-1.xml</loc>
  </sitemap>
  <sitemap>
    <loc>https://example.com/sitemap-2.xml</loc>
  </sitemap>
</sitemapindex>`;

    const res = parseSitemapXml(xml);
    expect(res.isValid).toBe(true);
    expect(res.urls).toEqual(["https://example.com/sitemap-1.xml", "https://example.com/sitemap-2.xml"]);
  });

  it("returns invalid if root tag is unexpected", () => {
    const xml = `<html><body>Not a sitemap</body></html>`;
    const res = parseSitemapXml(xml);
    expect(res.isValid).toBe(false);
    expect(res.urls).toEqual([]);
    expect(res.error).toContain("neither <urlset> nor <sitemapindex>");
  });

  it("handles malformed XML cleanly", () => {
    const xml = `<urlset><url><loc>https://example.com</loc></urlset`;
    const res = parseSitemapXml(xml);
    expect(res.isValid).toBe(false);
    expect(res.urls).toEqual([]);
    expect(res.error).toBeDefined();
  });
});
