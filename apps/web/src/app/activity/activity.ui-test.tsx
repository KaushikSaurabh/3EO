import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import ActivityPage from "./page";
import { buildActivity, checkFor, type ActivityRaw } from "@/lib/activity-data";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), raw: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/tenant-data", () => ({ fetchPilotTenant: mocks.tenant }));
vi.mock("@/lib/activity-data", async (original) => ({ ...(await original<object>()), fetchActivityRaw: mocks.raw }));

const NOW = new Date("2026-12-08T09:00:00Z");
const at = (iso: string) => new Date(iso);
const run = (id: string, taskId: string | null, pillar: string | null, started: string, status = "succeeded", tier = "A") =>
  ({ id, status, startedAt: at(started), finishedAt: status === "running" ? null : at(started.replace(":00:00Z", ":05:00Z")), taskId, pillar, tier: taskId ? tier : null });

const RAW: ActivityRaw = {
  timezone: "UTC", suspended: false, paidAllowance: 20, paidRunsThisMonth: 7, hasAnyRun: true,
  openIssues: 4, resolvedIssues: 1, pendingDrafts: 2, pendingReports: 1, approved: 1,
  runs: [
    run("r-progress", "ga4-analysis", "SEO", "2026-12-08T08:50:00Z", "running"),
    run("r-stuck", "psi-cwv", "SEO", "2026-12-08T07:00:00Z", "running"),
    run("r-draft", "article-writer", "SEO", "2026-12-07T16:00:00Z"),
    run("r-issues", "sitemap-review", "SEO", "2026-12-07T15:00:00Z"),
    run("r-routine-1", "sitemap-review", "SEO", "2026-12-06T15:00:00Z"),
    run("r-routine-2", "ai-crawler-audit", "AEO", "2026-12-06T14:00:00Z"),
    run("r-report", "monthly-report", "Cross", "2026-12-06T13:00:00Z"),
    run("r-paid", "backlink-list", "SEO", "2026-12-04T13:00:00Z", "succeeded", "C"),
    run("r-failed", "rank-tracking", "SEO", "2026-12-05T13:00:00Z", "failed", "C"),
    run("r-recovered", "on-page-content-health", "SEO", "2026-11-24T13:00:00Z", "failed", "B"),
    run("r-unknown", "some-future-task", "GEO", "2026-12-03T13:00:00Z"),
    run("r-resumed", null, null, "2026-12-03T12:00:00Z"),
    run("r-before-1", "sitemap-review", "SEO", "2026-10-20T12:00:00Z"),
    run("r-before-2", "sitemap-review", "SEO", "2026-10-21T12:00:00Z"),
  ],
  newFindings: [
    { taskId: "sitemap-review", firstSeenAt: at("2026-12-07T15:02:00Z") },
    { taskId: "sitemap-review", firstSeenAt: at("2026-12-07T15:03:00Z") },
    { taskId: "some-future-task", firstSeenAt: at("2026-12-03T13:01:00Z") },
  ],
  artifacts: [
    { id: "a-draft", runId: "r-draft", kind: "blog_post_draft", status: "pending_review", generatedAt: at("2026-12-06T13:00:00Z") },
    { id: "a-report", runId: "r-report", kind: "monthly_report", status: "pending_review", generatedAt: at("2026-12-06T13:00:00Z") },
    { id: "a-list", runId: "r-paid", kind: "backlink_list", status: "pending_review", generatedAt: at("2026-12-06T13:00:00Z") },
  ],
  paused: [{ taskId: "keyword-research", pillar: "SEO", reason: "quota_reached", used: 20, limit: 20, lastSeenAt: at("2026-12-07T10:00:00Z") }],
  schedules: [
    { taskId: "article-writer", pillar: "SEO", cadence: "hourly", nextRunAt: at("2026-12-07T16:27:00Z"), lastRunAt: at("2026-12-08T08:00:00Z") },
    { taskId: "sitemap-review", pillar: "SEO", cadence: "daily", nextRunAt: at("2026-12-08T03:00:00Z"), lastRunAt: at("2026-12-07T15:05:00Z") },
    { taskId: "rank-tracking", pillar: "SEO", cadence: "weekly", nextRunAt: at("2026-12-12T13:00:00Z"), lastRunAt: at("2026-11-28T13:00:00Z") },
    { taskId: "on-page-content-health", pillar: "SEO", cadence: "monthly", nextRunAt: at("2026-12-25T08:00:00Z"), lastRunAt: at("2026-11-26T00:00:00Z") },
  ],
};

const as = (role: string) => mocks.tenant.mockResolvedValue({ id: "t1", name: "Brand One", role });
const render = async (query: Record<string, string> = {}) => renderToStaticMarkup(await ActivityPage({ searchParams: Promise.resolve(query) }));
// What a person reads: tags and attributes (page addresses) removed.
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  mocks.raw.mockResolvedValue(RAW);
  as("viewer");
});
afterAll(() => vi.useRealTimers());

describe("Activity: what was done and what is next", () => {
  it("lists only checks that produced something or failed, and counts the rest in one line", async () => {
    const page = text(await render({ all: "1" }));
    expect(page).toContain("2 new issues found");
    expect(page).toContain("Draft ready for review");
    expect(page).toContain("Report ready");
    expect(page).toContain("Figures updated");
    expect(page).toContain("In progress");
    expect(page).toContain("2 routine checks ran in the last 30 days with nothing new to report.");
    expect(text(await render())).toContain("Show all");
    expect(page).not.toContain("No issues found");
  });

  it("the headline numbers cover 30 days and are set against the 30 days before", async () => {
    // completed: draft, issues, 2 routine, report, paid list, unknown = 7. failed: stuck, rank tracking, on-page = 3. before: 2.
    const view = buildActivity(RAW, { now: NOW, manager: false });
    expect(view.totals).toEqual({ completed: 7, failed: 3, newIssues: 3, resolvedIssues: 1, prepared: 2, approved: 1 });
    expect(view.previous).toEqual({ completed: 2, newIssues: 0, prepared: 0 });
    expect(view.rows.some((r) => r.key.startsWith("r-before"))).toBe(false);
    const page = text(await render());
    expect(page).toContain("+5 vs the previous 30 days");
    expect(page).toContain("3 could not complete");
  });

  it("the chart has one bar per day and its counts add up to the total", () => {
    const view = buildActivity(RAW, { now: NOW, manager: false });
    expect(view.days).toHaveLength(30);
    expect(view.days.reduce((sum, d) => sum + d.completed, 0)).toBe(view.totals.completed);
    expect(view.days.reduce((sum, d) => sum + d.failed, 0)).toBe(view.totals.failed);
    expect(view.byArea).toEqual([{ area: "SEO", completed: 4 }, { area: "AEO", completed: 1 }, { area: "GEO", completed: 1 }, { area: "All areas", completed: 1 }]);
  });

  it("what needs the person comes with a button to act on it", async () => {
    const html = await render();
    expect(text(html)).toContain("2 drafts ready for your review");
    expect(text(html)).toContain("4 open issues on your site to fix");
    expect(html).toContain('href="/studio?status=pending_review"');
    expect(html).toContain('href="/opportunities"');
  });

  it("the next seven days count a daily check on each day", () => {
    const view = buildActivity(RAW, { now: NOW, manager: false });
    expect(view.week.map((d) => d.count)).toEqual([1, 1, 1, 1, 2, 1, 1]);
    expect(view.cadences).toEqual([{ howOften: "Daily", count: 1 }, { howOften: "Weekly", count: 1 }, { howOften: "Monthly", count: 1 }]);
  });

  it("a check running past the 30 minute cap is shown as could not complete, never in progress forever", async () => {
    const view = buildActivity(RAW, { now: NOW, manager: false });
    expect(view.rows.find((r) => r.key === "r-stuck")?.result).toBe("Could not complete");
    expect(view.rows.find((r) => r.key === "r-progress")?.result).toBe("In progress");
    expect(view.problems.some((p) => p.key === "r-stuck")).toBe(true);
  });

  it("a failure is a problem until the same check completes again", async () => {
    const view = buildActivity(RAW, { now: NOW, manager: false });
    expect(view.problems.find((p) => p.key === "r-failed")?.meaning).toBe("Rank tracking was not updated on 5 Dec 2026. The next check is on 12 Dec 2026.");
    expect(view.problems.some((p) => p.key === "r-recovered")).toBe(false);
    expect(view.rows.find((r) => r.key === "r-recovered")?.result).toBe("Could not complete");
  });

  it("an overdue check is never given a date in the past, and dates follow the brand's timezone", async () => {
    expect(buildActivity(RAW, { now: NOW, manager: false }).upcoming[0]).toMatchObject({ check: "Sitemap monitoring", next: "8 Dec 2026" });
    const late = buildActivity({ ...RAW, timezone: "Asia/Kolkata" }, { now: at("2026-12-08T20:00:00Z"), manager: false });
    expect(late.upcoming[0]?.next).toBe("9 Dec 2026");
    expect(buildActivity({ ...RAW, timezone: "Not/AZone" }, { now: NOW, manager: false }).timezone).toBe("UTC");
  });

  it("background work that runs every tick is left out of Coming up", async () => {
    expect(buildActivity(RAW, { now: NOW, manager: false }).upcoming.map((u) => u.check)).toEqual(["Sitemap monitoring", "Rank tracking", "On-page content health"]);
  });

  it("the monthly score is a figure, not an issue", () => {
    const raw = { ...RAW, runs: [run("r-score", "health-score", "Cross", "2026-12-07T16:00:00Z")], artifacts: [], newFindings: [] };
    expect(buildActivity(raw, { now: NOW, manager: false }).rows[0]).toMatchObject({ check: "Composite health", result: "Figures updated", href: "/composite-health" });
  });

  it("the area filter narrows recent work", async () => {
    const page = text(await render({ area: "AEO" }));
    expect(page).toContain("Nothing new in the last 30 days for AEO.");
    expect(page).toContain("1 routine check ran in the last 30 days with nothing new to report.");
  });

  it("rows from a sample source carry the sample label", async () => {
    const view = buildActivity(RAW, { now: NOW, manager: true });
    expect(view.rows.filter((r) => r.sample).map((r) => r.key).sort()).toEqual(["r-failed", "r-paid"]);
    expect(view.paid).toEqual({ used: 7, allowance: 20, sample: true });
  });
});

describe("Activity: who sees what", () => {
  for (const role of ["viewer", "editor"]) {
    it(`${role} sees a paused check without the allowance`, async () => {
      as(role);
      const page = text(await render());
      expect(page).toContain("Paused until next month.");
      expect(page).not.toContain("allowance");
      expect(page).not.toContain("Paid checks this month");
      expect(page).not.toContain("20 of 20");
    });
  }
  for (const role of ["owner", "admin"]) {
    it(`${role} sees the allowance detail and the paid line`, async () => {
      as(role);
      const page = text(await render());
      expect(page).toContain("Paused: monthly allowance reached (20 of 20 paid checks used). Resumes next month.");
      expect(page).toContain("Paid checks this month");
      expect(page).toContain("7 of 20 used");
    });
  }
});

describe("Activity: never shows how the work is produced", () => {
  it("no task id, provider, tier, money or internal status reaches the reader, for any role", async () => {
    for (const role of ["viewer", "owner"]) {
      as(role);
      const page = text(await render());
      for (const run of RAW.runs) if (run.taskId) expect(page, run.taskId).not.toContain(run.taskId);
      for (const banned of ["$", "DataForSEO", "dataforseo", "Elmo", "LLM", "Tier", "tier_c", "lint", "pending_review", "cron", "tick"]) expect(page, banned).not.toContain(banned);
    }
  });

  it("an id with no entry is given a neutral name", () => {
    expect(checkFor("some-future-task")).toEqual({ label: "Scheduled check", href: null });
    expect(checkFor("constructor").label).toBe("Scheduled check");
    expect(checkFor("sitemap-review")).toEqual({ label: "Sitemap monitoring", href: "/technical/sitemap" });
  });

  it("the data file does not read step names, errors or costs at all", () => {
    const source = readFileSync(fileURLToPath(new URL("../../lib/activity-data.ts", import.meta.url)), "utf8").replace(/^\s*\/\/.*$/gm, "");
    for (const column of ["step_name", "last_error", "cost_usd", "usage_ledger", "idempotency_key", ".result\""]) expect(source, column).not.toContain(column);
  });
});

describe("Activity: empty and edge states", () => {
  it("a new brand with nothing run yet", async () => {
    mocks.raw.mockResolvedValue({ ...RAW, hasAnyRun: false, runs: [], newFindings: [], artifacts: [], paused: [] });
    const page = text(await render());
    expect(page).toContain("No checks have run yet. The first checks are scheduled for 8 Dec 2026.");
    expect(page).toContain("Coming up");
    expect(page).not.toContain("Latest results");
    expect(page).not.toContain("Checks per day");
  });

  it("nothing scheduled: owners get a link to Brand settings, viewers do not", async () => {
    mocks.raw.mockResolvedValue({ ...RAW, schedules: [] });
    expect(await render()).not.toContain("/settings/brand");
    as("owner");
    const html = await render();
    expect(text(html)).toContain("No checks are scheduled for this brand.");
    expect(html).toContain('href="/settings/brand"');
  });

  it("a suspended brand shows no upcoming checks", async () => {
    mocks.raw.mockResolvedValue({ ...RAW, suspended: true });
    const page = text(await render());
    expect(page).toContain("Checks are paused for this brand.");
    expect(page).not.toContain("Coming up");
    expect(page).not.toContain("The next check is on");
  });

  it("no accessible brand renders without querying", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect(text(await render())).toContain("No brand to show");
    expect(mocks.raw).not.toHaveBeenCalled();
  });

  it("has no form, button or write action", async () => {
    as("owner");
    const html = await render({ all: "1" });
    expect(html).not.toMatch(/<form|<button|<input/);
  });
});
