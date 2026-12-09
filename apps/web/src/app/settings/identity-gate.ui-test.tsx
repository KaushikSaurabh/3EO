import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PeoplePage from "./people/page";
import OrganizationPage from "./organization/page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), view: vi.fn(), me: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.me }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/organization-data", async (original) => ({ ...(await original<object>()), fetchOrganizationView: mocks.view }));

const VIEW = {
  organization: { id: "o1", name: "Org A", createdAt: new Date("2026-12-01T00:00:00Z") },
  brands: [{ id: "t1", name: "Brand One" }],
  members: [{ id: "m1", userId: "u1", email: "secret.member@a.test", name: null, role: "owner", brandNames: "all", brandIds: [] }],
  invites: [{ id: "i1", email: "secret.invitee@a.test", role: "viewer", invitedBy: "secret.member@a.test", expiresAt: new Date("2027-01-01T00:00:00Z"), expired: false }],
};
const as = (role: string) => mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.view.mockResolvedValue(VIEW);
  mocks.me.mockResolvedValue({ id: "u-me", email: "me@a.test" });
});

describe("members and organization are for owners and admins only", () => {
  for (const [name, Page] of [["People", PeoplePage], ["Organization", OrganizationPage]] as const) {
    for (const role of ["editor", "viewer"]) {
      it(`${name}: ${role} sees a refusal, no query runs, no email is printed`, async () => {
        as(role);
        const html = renderToStaticMarkup(await Page({}));
        expect(html).toContain("Only owners and admins can see this");
        expect(mocks.view).not.toHaveBeenCalled();
        expect(html).not.toContain("secret.");
      });
    }
  }

  for (const role of ["owner", "admin"]) {
    it(`People: ${role} sees members and invites`, async () => {
      as(role);
      const html = renderToStaticMarkup(await PeoplePage({}));
      expect(mocks.view).toHaveBeenCalledTimes(1);
      expect(html).toContain("secret.member@a.test");
      expect(html).toContain("secret.invitee@a.test");
    });
  }

  it("Organization: an admin sees the organization", async () => {
    as("admin");
    const html = renderToStaticMarkup(await OrganizationPage({}));
    expect(html).toContain("Org A");
    expect(html).toContain("Brand One");
  });

  it("no accessible brand renders the empty state without querying", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(renderToStaticMarkup(await PeoplePage({}))).toContain("No brand available");
    expect(mocks.view).not.toHaveBeenCalled();
  });
});

describe("People: who can manage whom", () => {
  const PEOPLE = { ...VIEW, brands: [{ id: "t1", name: "Brand One" }, { id: "t2", name: "Brand Two" }], invites: [], members: [
    { id: "m-owner", userId: "u-owner", email: "owner@a.test", name: "Olivia", role: "owner", brandNames: "all", brandIds: [] },
    { id: "m-me", userId: "u-me", email: "me@a.test", name: null, role: "admin", brandNames: "all", brandIds: [] },
    { id: "m-editor", userId: "u-editor", email: "editor@a.test", name: null, role: "editor", brandNames: ["Brand Two"], brandIds: ["t2"] },
  ] };
  const row = (html: string, email: string) => html.slice(html.indexOf(email)).split("</tr>")[0]!;

  it("an admin can add people and change an editor, but not an owner, and not themselves", async () => {
    as("admin");
    mocks.view.mockResolvedValue(PEOPLE);
    const html = renderToStaticMarkup(await PeoplePage({}));
    expect(html).toContain("Add a person");
    // The owner role is not offered to an admin anywhere on the page.
    expect(html).not.toContain('<option value="owner"');
    expect(row(html, "owner@a.test")).toContain("Owner only");
    expect(row(html, "owner@a.test")).not.toContain('name="member"');
    expect(row(html, "me@a.test")).toContain("You");
    expect(row(html, "me@a.test")).not.toContain('name="member"');
    const editor = row(html, "editor@a.test");
    expect(editor).toContain('name="member" value="m-editor"');
    expect(editor).toContain("Remove from organization");
    // The form opens on the person's current role and brands.
    expect(editor).toContain('<option value="editor" selected="">Editor</option>');
    const box = (brand: string) => editor.match(new RegExp(`<input[^>]*value="${brand}"[^>]*>`))?.[0] ?? "";
    expect(box("t2")).toContain("checked");
    expect(box("t1")).not.toContain("checked");
  });

  it("an owner is offered the owner role and can change another owner", async () => {
    as("owner");
    mocks.view.mockResolvedValue(PEOPLE);
    const html = renderToStaticMarkup(await PeoplePage({}));
    expect(html).toContain('<option value="owner"');
    expect(row(html, "owner@a.test")).toContain('name="member" value="m-owner"');
  });

  it("shows the outcome of an action from a fixed list and ignores anything else in the address", async () => {
    as("owner");
    mocks.view.mockResolvedValue(PEOPLE);
    const shown = renderToStaticMarkup(await PeoplePage({ searchParams: Promise.resolve({ people: "owner_only" }) }));
    expect(shown).toContain('role="alert"');
    expect(shown).toContain("Only an owner can add, change or remove an owner.");
    const ignored = renderToStaticMarkup(await PeoplePage({ searchParams: Promise.resolve({ people: "<script>alert(1)</script>" }) }));
    expect(ignored).not.toContain("people-notice");
    expect(ignored).not.toContain("alert(1)");
  });
});

describe("Organization: deleting a brand", () => {
  const TWO = { ...VIEW, brands: [{ id: "t1", name: "Brand One" }, { id: "t2", name: "Brand Two" }] };
  const row = (html: string, name: string) => html.slice(html.indexOf(`<td>${name}</td>`)).split("</tr>")[0]!;

  it("an owner can delete another brand, never the one being viewed", async () => {
    as("owner");
    mocks.view.mockResolvedValue(TWO);
    const html = renderToStaticMarkup(await OrganizationPage({}));
    expect(row(html, "Brand Two")).toContain('name="brand" value="t2"');
    expect(row(html, "Brand Two")).toContain("Delete Brand Two");
    expect(row(html, "Brand Two")).toContain("Only a brand that has never run a check can be deleted.");
    expect(row(html, "Brand One")).toContain("Open another brand to delete this one");
    expect(row(html, "Brand One")).not.toContain('name="brand"');
  });

  it("an admin sees no delete control at all", async () => {
    as("admin");
    mocks.view.mockResolvedValue(TWO);
    const html = renderToStaticMarkup(await OrganizationPage({}));
    expect(html).not.toMatch(/Delete Brand|name="brand"|>Manage</);
  });

  it("explains a refusal from the fixed list", async () => {
    as("owner");
    mocks.view.mockResolvedValue(TWO);
    const html = renderToStaticMarkup(await OrganizationPage({ searchParams: Promise.resolve({ brand: "has_history" }) }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Pause it instead.");
  });
});
