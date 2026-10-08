import { vi } from "vitest";

// Sidebar/TopbarSection (rounds 011/014) use usePathname()/useSearchParams()
// for real active-state highlighting. Existing UI tests render these in
// isolation via renderToStaticMarkup, outside Next's router context, so
// neither hook has anything to read from. None of the existing assertions
// check active-state by path/query - they check that a given destination/
// label pair exists - so fixed stubs are correct for them. A test that
// needs to assert active-state for a specific path can still override
// this with its own vi.mock.
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
