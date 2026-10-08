import { vi } from "vitest";

// Sidebar (round 011) uses usePathname() for real active-state highlighting.
// Existing UI tests render Sidebar in isolation via renderToStaticMarkup,
// outside Next's router context, so usePathname() has nothing to read from.
// None of the existing assertions check active-state by path - they check
// that a given destination/label pair exists - so a fixed stub path is
// correct for them. A test that needs to assert active-state for a
// specific path can still override this with its own vi.mock.
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));
