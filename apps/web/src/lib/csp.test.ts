import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, newNonce } from "./csp";

describe("the script policy", () => {
  const policy = contentSecurityPolicy("abc123", { connect: "https://project.supabase.co/auth/v1" });

  it("lets only scripts carrying this response's code run", () => {
    expect(policy).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    const scripts = policy.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(scripts).not.toMatch(/unsafe-inline|unsafe-eval|\*|https:|data:/);
  });

  it("closes the other routes an injected page could use", () => {
    for (const directive of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"]) expect(policy.split("; ")).toContain(directive);
  });

  it("allows the sign-in service by its origin only, and nothing when it is not set or not an address", () => {
    expect(policy).toContain("connect-src 'self' https://project.supabase.co");
    expect(policy).not.toContain("/auth/v1");
    for (const connect of [undefined, null, "", "not an address"]) expect(contentSecurityPolicy("n", { connect })).toContain("connect-src 'self';");
  });

  it("loosens only what the development server needs, and only in development", () => {
    const dev = contentSecurityPolicy("n", { dev: true });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain("ws:");
    expect(contentSecurityPolicy("n", { dev: false })).not.toMatch(/unsafe-eval|ws:/);
  });

  it("uses a different code every time", () => {
    const codes = new Set(Array.from({ length: 50 }, newNonce));
    expect(codes.size).toBe(50);
    for (const code of codes) expect(code).toMatch(/^[A-Za-z0-9+/=]{20,}$/);
  });
});
