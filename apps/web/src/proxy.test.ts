import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/proxy", () => ({ updateSession: vi.fn() }));
import { config } from "./proxy";

// The pattern decides which requests pass through the session check and receive the script policy.
// Only real static files are exempt. A page address must never be exempt because of how it happens to end.
describe("which requests the proxy handles", () => {
  const handled = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  it.each(["/", "/login", "/reports", "/findings/abcpng", "/studio/xsvg", "/search/keyword-research", "/settings/people?people=added", "/a.png/more"])("handles the page %s", (path) => {
    expect(handled(path)).toBe(true);
  });

  it.each(["/logo.png", "/images/chart.svg", "/photo.JPG".toLowerCase(), "/_next/static/chunks/main.js", "/_next/image", "/favicon.ico"])("leaves the static file %s alone", (path) => {
    expect(handled(path)).toBe(false);
  });

  it("writes the dot before a file extension as a literal dot", () => {
    expect(config.matcher[0]).toContain("\\.(?:svg|png|jpg|jpeg|gif|webp)$");
  });
});
