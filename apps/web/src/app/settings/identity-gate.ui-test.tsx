import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PeoplePage from "./people/page";
import OrganizationPage from "./organization/page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), view: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/organization-data", async (original) => ({ ...(await original<object>()), fetchOrganizationView: mocks.view }));

const VIEW = {
  organization: { id: "o1", name: "Org A", createdAt: new Date("2026-12-01T00:00:00Z") },
  brands: [{ id: "t1", name: "Brand One" }],
  members: [{ id: "m1", email: "secret.member@a.test", name: null, role: "owner", brandNames: "all" }],
  invites: [{ id: "i1", email: "secret.invitee@a.test", role: "viewer", invitedBy: "secret.member@a.test", expiresAt: new Date("2027-01-01T00:00:00Z"), expired: false }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One" });
  mocks.view.mockResolvedValue(VIEW);
});
afterEach(() => { delete process.env.IDENTITY_PAGES_ENABLED; });

describe("identity pages are off until sign-in exists", () => {
  for (const [name, Page] of [["People", PeoplePage], ["Organization", OrganizationPage]] as const) {
    it(`${name}: default off shows a notice, never queries, never prints emails`, async () => {
      const html = renderToStaticMarkup(await Page());
      expect(html).toContain("Not available until sign-in is set up");
      expect(mocks.view).not.toHaveBeenCalled();
      expect(html).not.toContain("secret.");
    });

    it(`${name}: any value other than "true" stays off`, async () => {
      process.env.IDENTITY_PAGES_ENABLED = "1";
      await Page();
      expect(mocks.view).not.toHaveBeenCalled();
    });
  }

  it("People: explicit opt-in renders members and invites", async () => {
    process.env.IDENTITY_PAGES_ENABLED = "true";
    const html = renderToStaticMarkup(await PeoplePage());
    expect(mocks.view).toHaveBeenCalledTimes(1);
    expect(html).toContain("secret.member@a.test");
    expect(html).toContain("secret.invitee@a.test");
  });

  it("Organization: explicit opt-in renders the organization", async () => {
    process.env.IDENTITY_PAGES_ENABLED = "true";
    const html = renderToStaticMarkup(await OrganizationPage());
    expect(html).toContain("Org A");
    expect(html).toContain("Brand One");
  });
});
