import { describe, it, expect } from "vitest";
import { findTrustedSources, normalizeDomainList, scoreLabel, topicTokens } from "./trusted-sources.js";

const PUBLIC = async () => ["93.184.216.34"];
const page = (body: string) => `<html><head><title>t</title></head><body><article><h1>Notice</h1><p>${body}</p></article></body></html>`;
const LONG = "UGC NET application fee and exam dates for the general category are listed here. ".repeat(8);

function site(files: Record<string, { type: string; body: string } | { redirect: string }>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    const hit = files[u.host + u.pathname];
    if (!hit) return new Response("nope", { status: 404 });
    if ("redirect" in hit) return new Response(null, { status: 301, headers: { location: hit.redirect } });
    return new Response(hit.body, { status: 200, headers: { "content-type": hit.type } });
  }) as typeof fetch;
}

describe("helpers", () => {
  it("normalizes and validates domains", () => {
    expect(normalizeDomainList(["https://www.UGCNET.nta.ac.in/x", "bad domain", "nta.ac.in", "nta.ac.in", "localhost"])).toEqual(["ugcnet.nta.ac.in", "nta.ac.in"]);
  });
  it("tokenises a topic and scores labels by overlap", () => {
    expect(topicTokens("What is the UGC NET application fee?")).toEqual(["ugc", "net", "application", "fee"]);
    expect(scoreLabel("ugcnet application fee", ["ugc", "net", "application", "fee"])).toBe(4);
  });
});

describe("findTrustedSources", () => {
  const sitemap = `<urlset><loc>https://official.example/ugcnet/application-fee</loc><loc>https://official.example/about-us</loc><loc>https://official.example/files/fee.pdf</loc></urlset>`;
  it("reads the best matching page from the sitemap and returns its text", async () => {
    const fetchFn = site({
      "official.example/sitemap.xml": { type: "application/xml", body: sitemap },
      "official.example/ugcnet/application-fee": { type: "text/html", body: page(LONG) },
      "official.example/about-us": { type: "text/html", body: page(LONG) },
    });
    const r = await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn, dnsResolver: PUBLIC });
    expect(r.pages.map((p) => p.url)).toEqual(["https://official.example/ugcnet/application-fee"]);
    expect(r.pages[0]!.text).toContain("application fee");
  });
  it("falls back to home page links when there is no sitemap", async () => {
    const fetchFn = site({
      "official.example/": { type: "text/html", body: `<a href="/ugcnet/application-fee">Application fee</a><a href="/jobs">Jobs</a>` },
      "official.example/ugcnet/application-fee": { type: "text/html", body: page(LONG) },
    });
    const r = await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn, dnsResolver: PUBLIC });
    expect(r.pages).toHaveLength(1);
  });
  it("never leaves the trusted domains, even through a redirect, and never reaches a private address", async () => {
    const evil = site({
      "official.example/sitemap.xml": { type: "application/xml", body: `<urlset><loc>https://official.example/ugcnet/application-fee</loc></urlset>` },
      "official.example/ugcnet/application-fee": { redirect: "https://evil.example/steal" },
      "evil.example/steal": { type: "text/html", body: page(LONG) },
    });
    expect((await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn: evil, dnsResolver: PUBLIC })).pages).toEqual([]);
    const ok = site({
      "official.example/sitemap.xml": { type: "application/xml", body: `<urlset><loc>https://official.example/ugcnet/application-fee</loc></urlset>` },
      "official.example/ugcnet/application-fee": { type: "text/html", body: page(LONG) },
    });
    expect((await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn: ok, dnsResolver: async () => ["10.0.0.5"] })).pages).toEqual([]);
  });
  it("skips pages too short or off topic, and returns nothing without domains or topic words", async () => {
    const fetchFn = site({
      "official.example/sitemap.xml": { type: "application/xml", body: sitemap },
      "official.example/ugcnet/application-fee": { type: "text/html", body: page("Short.") },
    });
    expect((await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn, dnsResolver: PUBLIC })).pages).toEqual([]);
    expect(await findTrustedSources({ domains: [], topic: "UGC NET application fee" })).toEqual({ pages: [], tried: 0 });
    expect(await findTrustedSources({ domains: ["official.example"], topic: "the and" })).toEqual({ pages: [], tried: 0 });
  });
});

describe("findTrustedSources fragments", () => {
  it("reads a page once even when the links differ only by #fragment", async () => {
    const fetchFn = site({
      "official.example/": { type: "text/html", body: `<a href="/ugcnet/fee#a">Application fee</a><a href="/ugcnet/fee#b">Application fee</a>` },
      "official.example/ugcnet/fee": { type: "text/html", body: page(LONG) },
    });
    const r = await findTrustedSources({ domains: ["official.example"], topic: "UGC NET application fee", fetchFn, dnsResolver: PUBLIC });
    expect(r.pages.map((p) => p.url)).toEqual(["https://official.example/ugcnet/fee"]);
  });
});

import { isOfficialDomain, probeDomain } from "./trusted-sources.js";
describe("official domains and probing", () => {
  it("recognises government, regulator and university domains only", () => {
    for (const d of ["nta.ac.in", "ugcnet.nta.ac.in", "ugc.gov.in", "meity.gov.in", "mit.edu", "ox.ac.uk", "who.int", "service.gov.uk", "education.gouv.fr", "x.edu.au"]) expect(isOfficialDomain(d), d).toBe(true);
    for (const d of ["bigblog.com", "edunews.today", "gov.example.com", "ac.fake.com", "evil.ac", "x.nic.io", "foo.gov.xx", "gov.in", "evilgov.com", "nic.in.evil.com"]) expect(isOfficialDomain(d), d).toBe(false);
  });
  it("probes: a real HTML page passes, a missing or private one does not", async () => {
    const ok = site({ "official.example/": { type: "text/html", body: "<p>hi</p>" } });
    expect(await probeDomain("official.example", ok, PUBLIC)).toBe(true);
    expect(await probeDomain("official.example", site({}), PUBLIC)).toBe(false);
    expect(await probeDomain("official.example", ok, async () => ["10.0.0.1"])).toBe(false);
  });
});
