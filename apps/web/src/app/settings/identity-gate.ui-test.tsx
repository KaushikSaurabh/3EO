import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
const as = (role: string) => mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.view.mockResolvedValue(VIEW);
});

describe("members and organization are for owners and admins only", () => {
  for (const [name, Page] of [["People", PeoplePage], ["Organization", OrganizationPage]] as const) {
    for (const role of ["editor", "viewer"]) {
      it(`${name}: ${role} sees a refusal, no query runs, no email is printed`, async () => {
        as(role);
        const html = renderToStaticMarkup(await Page());
        expect(html).toContain("Only owners and admins can see this");
        expect(mocks.view).not.toHaveBeenCalled();
        expect(html).not.toContain("secret.");
      });
    }
  }

  for (const role of ["owner", "admin"]) {
    it(`People: ${role} sees members and invites`, async () => {
      as(role);
      const html = renderToStaticMarkup(await PeoplePage());
      expect(mocks.view).toHaveBeenCalledTimes(1);
      expect(html).toContain("secret.member@a.test");
      expect(html).toContain("secret.invitee@a.test");
    });
  }

  it("Organization: an admin sees the organization", async () => {
    as("admin");
    const html = renderToStaticMarkup(await OrganizationPage());
    expect(html).toContain("Org A");
    expect(html).toContain("Brand One");
  });

  it("no accessible brand renders the empty state without querying", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(renderToStaticMarkup(await PeoplePage())).toContain("No brand available");
    expect(mocks.view).not.toHaveBeenCalled();
  });
});
