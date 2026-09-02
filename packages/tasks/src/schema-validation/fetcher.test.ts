import { describe, it, expect } from "vitest";
import { isPrivateHostname, SafeHtmlFetcher } from "./fetcher.js";

describe("fetcher / SSRF security checks", () => {
  it("identifies private and loopback hostnames", () => {
    expect(isPrivateHostname("localhost")).toBe(true);
    expect(isPrivateHostname("127.0.0.1")).toBe(true);
    expect(isPrivateHostname("::1")).toBe(true);
    expect(isPrivateHostname("10.0.0.5")).toBe(true);
    expect(isPrivateHostname("172.20.0.1")).toBe(true);
    expect(isPrivateHostname("192.168.1.100")).toBe(true);
    expect(isPrivateHostname("169.254.169.254")).toBe(true);
    expect(isPrivateHostname("my-server.local")).toBe(true);
    expect(isPrivateHostname("internal.localhost")).toBe(true);

    expect(isPrivateHostname("example.com")).toBe(false);
    expect(isPrivateHostname("8.8.8.8")).toBe(false);
    expect(isPrivateHostname("schema.org")).toBe(false);
  });

  it("blocks non-http/https protocols", async () => {
    const fetcher = new SafeHtmlFetcher();
    await expect(fetcher.fetchHtml("file:///etc/passwd")).rejects.toThrow("Forbidden URL protocol");
    await expect(fetcher.fetchHtml("ftp://example.com/file")).rejects.toThrow("Forbidden URL protocol");
  });

  it("blocks private network URLs", async () => {
    const fetcher = new SafeHtmlFetcher();
    await expect(fetcher.fetchHtml("http://127.0.0.1/secret")).rejects.toThrow("private or loopback network blocked");
    await expect(fetcher.fetchHtml("http://localhost:8080/")).rejects.toThrow("private or loopback network blocked");
    await expect(fetcher.fetchHtml("http://169.254.169.254/latest/meta-data/")).rejects.toThrow("private or loopback network blocked");
  });
});
