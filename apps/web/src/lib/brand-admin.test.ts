import { describe, expect, it } from "vitest";
import { normalizeGa4, normalizeSearchConsole, normalizeSite, normalizeSitemap } from "./brand-admin";
import { pickBrand } from "./tenant-data";

describe("the brand shown is always one the person may open", () => {
  const allowed = [{ id: "oldest" }, { id: "second" }];
  it("shows the remembered brand when it is in their list", () => expect(pickBrand(allowed, "second")).toEqual({ id: "second" }));
  it("ignores a remembered brand that is not in their list", () => {
    for (const forged of ["someone-elses-brand", "", "' or 1=1 --", undefined]) expect(pickBrand(allowed, forged)).toEqual({ id: "oldest" });
  });
  it("shows nothing to a person with no brands, whatever the cookie says", () => expect(pickBrand([], "second")).toBeNull());
});

describe("a brand's website address", () => {
  it.each([
    ["example.com", "https://example.com"],
    ["https://Example.com/some/page?x=1", "https://example.com"],
    ["  http://shop.example.co.in/  ", "http://shop.example.co.in"],
  ])("%s is stored as %s", (input, stored) => expect(normalizeSite(input)).toBe(stored));
  it.each(["", "not a site", "localhost", "http://127.0.0.1", "javascript:alert(1)", "https://user:pass@example.com", "ftp://example.com", "x".repeat(250) + ".com"])("%s is refused", (input) => expect(normalizeSite(input)).toBeNull());
});

describe("Google connections", () => {
  it.each([["sc-domain:Example.com", "sc-domain:example.com"], ["https://example.com", "https://example.com/"], ["https://example.com/blog/", "https://example.com/"]])("Search Console property %s is stored as %s", (input, stored) => expect(normalizeSearchConsole(input)).toBe(stored));
  it.each(["example.com", "sc-domain:", "sc-domain:localhost", "sc-domain:exa mple.com", "javascript:alert(1)", ""])("Search Console property %s is refused", (input) => expect(normalizeSearchConsole(input)).toBeNull());
  it.each([["548822723", "properties/548822723"], [" properties/548822723 ", "properties/548822723"]])("GA4 property %s is stored as %s", (input, stored) => expect(normalizeGa4(input)).toBe(stored));
  it.each(["G-ABC123", "properties/", "12", "548822723; drop table", ""])("GA4 property %s is refused", (input) => expect(normalizeGa4(input)).toBeNull());
  it("a sitemap is a full address of a file", () => {
    expect(normalizeSitemap("https://example.com/sitemap-index.xml")).toBe("https://example.com/sitemap-index.xml");
    for (const bad of ["example.com/sitemap.xml", "https://example.com", "https://example.com/", "https://localhost/sitemap.xml", "ftp://example.com/sitemap.xml"]) expect(normalizeSitemap(bad), bad).toBeNull();
  });
});
