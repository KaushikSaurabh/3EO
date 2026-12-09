import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BrandSettingsPage from "./page";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), settings: vi.fn(), saved: vi.fn(), suggestion: vi.fn(), sources: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/brand-settings-data", () => ({ fetchBrandSettings: mocks.settings }));
vi.mock("@/lib/brand-setup", async (original) => ({ ...(await original<object>()), fetchSavedSetup: mocks.saved, fetchSuggestion: mocks.suggestion }));
vi.mock("@/lib/source-suggestions", async (original) => ({ ...(await original<object>()), fetchSourceSuggestions: mocks.sources }));
vi.mock("./actions", () => ({ saveBrandSetupAction: vi.fn(), decideSourceAction: vi.fn(), saveConnectionsAction: vi.fn(), startChecksAction: vi.fn(), pauseBrandAction: vi.fn() }));
vi.mock("@/lib/service-account", () => ({ serviceAccountEmail: () => "reader@service.example" }));

const settings = {
  name: "Brand", organizationName: "Org", reportingTimezone: "UTC", locationCode: 2356, languageCode: "en", tierCEnabled: false,
  tierCMonthlyTaskRuns: 0, tierCRunsThisMonth: 0, config: [], scheduledTasks: [], spendThisMonth: [],
};
const render = async (role: string, query: Record<string, string> = {}) => {
  mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand", role });
  return renderToStaticMarkup(await BrandSettingsPage({ searchParams: Promise.resolve(query) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sources.mockResolvedValue([]);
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
    expect(html).toContain("no suggestions for this brand yet");
    expect(html).toContain("Save setup");
  });

  it("shows a fixed message for a known error code", async () => {
    expect(await render("owner", { setup: "saved" })).toContain("Setup saved");
    expect(await render("owner", { setup: "invalid", code: "no_platform" })).toContain("Choose at least one AI platform.");
  });

  it("never reflects text from the URL: a crafted link cannot put its own words in an alert", async () => {
    const spoof = "Your session expired. Call 555-0100 to restore access.";
    const viaReason = await render("owner", { setup: "invalid", reason: spoof });
    expect(viaReason).not.toContain("555-0100");
    expect(viaReason).toContain("That setup is not valid.");
    const viaCode = await render("owner", { setup: "invalid", code: spoof });
    expect(viaCode).not.toContain("555-0100");
    expect(viaCode).toContain("That setup is not valid.");
    const html = await render("owner", { setup: "invalid", code: "<img src=x onerror=alert(1)>" });
    expect(html).not.toContain("<img src=x");
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])("a prototype-style code %s is not treated as a known code", async (code) => {
    const html = await render("owner", { setup: "invalid", code });
    expect(html).toContain("That setup is not valid.");
    // had the lookup hit Object.prototype, the "message" would be a stringified function
    expect(html).not.toContain("[native code]");
  });

  it("ignores unknown setup values entirely", async () => {
    const unknown = await render("owner", { setup: "hacked" });
    expect(unknown).not.toContain('role="alert"');
    expect(unknown).not.toContain('role="status"');
  });
});

describe("paid research budget line", () => {
  it("states the paid-run allowance and what is used, in runs and never in money", async () => {
    mocks.settings.mockResolvedValue({
      ...settings, tierCEnabled: true, tierCMonthlyTaskRuns: 20, tierCRunsThisMonth: 3,
      spendThisMonth: [{ source: "dataforseo", usd: "1.25" }, { source: "elmo", usd: "0.50" }, { source: "llm", usd: "3.40" }],
    });
    const html = await render("owner");
    expect(html).toContain("3 of 20 runs used this month.");
    expect(html).toContain("these checks pause and resume next month");
    // Work is counted, not money: no amount and no supplier name reaches a page a client can open.
    expect(html).not.toMatch(/\$\d|3\.40|dataforseo|elmo/i);
    expect(html).not.toContain("not yet enforced");
  });
});

describe("suggested source sites", () => {
  it("shows the app's proposals with yes and no to an owner, and nothing to an editor", async () => {
    mocks.settings.mockResolvedValue(settings);
    mocks.saved.mockResolvedValue({ brandNames: [], competitors: [], prompts: [], platforms: [], trustedSources: [] });
    mocks.suggestion.mockResolvedValue(null);
    mocks.sources.mockResolvedValue([{ domain: "nta.ac.in", official: true }, { domain: "bigblog.com", official: false }]);
    const owner = await render("owner");
    expect(owner).toContain("Suggested source sites");
    expect(owner).toContain("nta.ac.in");
    expect(owner).toContain("Looks like a government, regulator or university site");
    expect(owner).toContain("Not an official-looking domain: check it before saying yes");
    expect(owner).toContain("Use it");
    expect(owner).toContain("Not this one");
    const editor = await render("editor");
    expect(editor).not.toContain("Suggested source sites");
  });
  it("shows the outcome of a decision from the URL code only, and ignores an unknown code", async () => {
    mocks.settings.mockResolvedValue(settings);
    mocks.saved.mockResolvedValue({ brandNames: [], competitors: [], prompts: [], platforms: [], trustedSources: [] });
    mocks.suggestion.mockResolvedValue(null);
    expect(await render("owner", { sources: "yes" })).toContain("Articles can now take facts from this site.");
    expect(await render("owner", { sources: "constructor" })).not.toContain("Suggested source sites");
  });
});

describe("connecting, starting and pausing a brand", () => {
  const flat = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const config = [
    { provider: "site", type: "base_url", label: "Website URL", usedBy: [], value: "https://example.com", verifiedAt: null },
    { provider: "gsc", type: "site_url", label: "Search Console property", usedBy: [], value: "sc-domain:example.com", verifiedAt: null },
    { provider: "ga4", type: "property_id", label: "GA4 property", usedBy: [], value: null, verifiedAt: null },
  ];
  const schedule = [{ task_id: "gsc-health", cadence: "daily", next_run_at: new Date("2026-12-10T00:00:00Z"), last_run_at: null }];

  it("a new brand offers Start checks and the connection fields, filled with what is saved", async () => {
    mocks.settings.mockResolvedValue({ ...settings, config, pausedAt: null });
    const html = await render("owner");
    const page = flat(html);
    expect(page).toContain("Not started Nothing runs for this brand until its checks are started.");
    expect(html).toContain(">Start checks</button>");
    expect(html).not.toContain("Pause this brand");
    expect(html).toMatch(/name="site"[^>]*value="https:\/\/example\.com"/);
    expect(html).toMatch(/name="searchConsole"[^>]*value="sc-domain:example\.com"/);
    expect(html).toMatch(/name="ga4"[^>]*value=""/);
    // The address to give read access to is shown; nothing else about the account is.
    expect(page).toContain("Google figures need read access for reader@service.example .");
    expect(page).not.toMatch(/private_key|BEGIN/);
  });

  it("a running brand offers Pause, and a paused one offers Resume", async () => {
    mocks.settings.mockResolvedValue({ ...settings, config, scheduledTasks: schedule, pausedAt: null });
    const running = await render("admin");
    expect(flat(running)).toContain("1 running On a schedule.");
    expect(running).toContain(">Pause this brand</button>");
    expect(running).not.toContain("Start checks");

    mocks.settings.mockResolvedValue({ ...settings, config, scheduledTasks: schedule, pausedAt: new Date("2026-12-01T10:00:00Z") });
    const paused = await render("admin");
    expect(flat(paused)).toContain("Paused Since");
    expect(paused).toContain(">Resume this brand</button>");
    expect(paused).not.toContain("Pause this brand");
  });

  it("a stop planned for the future still counts as running", async () => {
    mocks.settings.mockResolvedValue({ ...settings, config, scheduledTasks: schedule, pausedAt: new Date(Date.now() + 86_400_000) });
    expect(await render("owner")).toContain(">Pause this brand</button>");
  });

  it.each(["editor", "viewer"])("%s sees no controls and no account address", async (role) => {
    mocks.settings.mockResolvedValue({ ...settings, config, pausedAt: null });
    const html = await render(role);
    expect(html).not.toMatch(/Start checks|Pause this brand|Save connections|reader@service\.example/);
  });

  it("shows the outcome from a fixed list only", async () => {
    mocks.settings.mockResolvedValue({ ...settings, config, pausedAt: null });
    expect(await render("owner", { brand: "invalid_ga4" })).toContain("Enter the GA4 property ID");
    const forged = await render("owner", { brand: "<img src=x onerror=alert(1)>" });
    expect(forged).not.toContain("people-notice");
    expect(forged).not.toContain("onerror");
  });
});
