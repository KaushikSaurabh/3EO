import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BrandSettingsPage from "./page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), settings: vi.fn(), saved: vi.fn(), suggestion: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/brand-settings-data", () => ({ fetchBrandSettings: mocks.settings }));
vi.mock("@/lib/brand-setup", async (original) => ({ ...(await original<object>()), fetchSavedSetup: mocks.saved, fetchSuggestion: mocks.suggestion }));
vi.mock("./actions", () => ({ saveBrandSetupAction: vi.fn() }));

const settings = {
  name: "Brand", organizationName: "Org", reportingTimezone: "UTC", locationCode: 2356, languageCode: "en", tierCEnabled: false,
  tierCMonthlyBudgetUsd: "0", config: [], scheduledTasks: [], spendThisMonth: [],
};
const render = async (role: string, query: Record<string, string> = {}) => {
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand", role });
  return renderToStaticMarkup(await BrandSettingsPage({ searchParams: Promise.resolve(query) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.settings.mockResolvedValue(settings);
  mocks.saved.mockResolvedValue({ brandNames: [], competitors: [], prompts: [], platforms: [] });
  mocks.suggestion.mockResolvedValue({ aliases: ["EduNews"], competitors: [{ name: "EdSurge", domains: ["edsurge.com"] }], prompts: ["how do I choose a university abroad?"] });
});

describe("brand setup review form", () => {
  it.each(["owner", "admin"])("%s sees the form with the app's suggestions ticked", async (role) => {
    const html = await render(role);
    expect(html).toContain("Review suggested setup");
    expect(html).toContain(">Save setup</button>");
    expect(html).toContain("EdSurge");
    expect(html).toContain("how do I choose a university abroad?");
    expect(html).toMatch(/name="competitor"[^>]*checked/);
    expect(html).toContain("Grok");
  });

  it.each(["editor", "viewer"])("%s gets no form and no setup queries run", async (role) => {
    const html = await render(role);
    expect(html).not.toContain("Review suggested setup");
    expect(html).not.toContain("Save setup");
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.suggestion).not.toHaveBeenCalled();
  });

  it("with no research yet it says so and still offers entry", async () => {
    mocks.suggestion.mockResolvedValue(null);
    const html = await render("owner");
    expect(html).toContain("no research for this brand yet");
    expect(html).toContain("Save setup");
  });

  it("shows the outcome of a save, escaped, and ignores unknown values", async () => {
    expect(await render("owner", { setup: "saved" })).toContain("Setup saved");
    expect(await render("owner", { setup: "invalid", reason: "Choose at least one AI platform." })).toContain("Choose at least one AI platform.");
    const evil = await render("owner", { setup: "invalid", reason: "<img src=x onerror=alert(1)>" });
    expect(evil).not.toContain("<img src=x");
    const unknown = await render("owner", { setup: "hacked" });
    expect(unknown).not.toContain('role="alert"');
    expect(unknown).not.toContain('role="status"');
  });
});
