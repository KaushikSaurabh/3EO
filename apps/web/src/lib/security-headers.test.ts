import { describe, it, expect } from "vitest";
import config from "../../next.config";

describe("security headers", () => {
  it("are sent on every path, and the framework is not advertised", async () => {
    expect(config.poweredByHeader).toBe(false);
    const rules = await config.headers!();
    const all = rules.find((r) => r.source === "/:path*");
    expect(all).toBeDefined();
    const h = Object.fromEntries(all!.headers.map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Content-Security-Policy"]).toBe("frame-ancestors 'none'");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Strict-Transport-Security"]).toMatch(/^max-age=\d{7,}$/);
  });

  it("does not set a script CSP, which would break Next's inline scripts without per-request nonces", async () => {
    const rules = await config.headers!();
    for (const r of rules) for (const x of r.headers) if (x.key === "Content-Security-Policy") expect(x.value).not.toMatch(/script-src|default-src/);
  });
});
