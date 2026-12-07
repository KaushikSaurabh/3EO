import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { withTenant } from "../../../../packages/db/src/client.js";
import { fetchArticleRequests, fetchArticleUsage, fetchTopicSuggestions, requestArticle } from "./article-requests";

// Real Postgres incl. row-level security and row locks: the monthly cap is a hard business limit.
describe("article requests against real Postgres", () => {
  let t: TestDb;
  let tenantId: string;
  let otherId: string;
  let userId: string;
  const NOW = new Date("2026-12-15T10:00:00Z");

  const setCap = (id: string, cap: number) => t.db.updateTable("tenants").set({ monthly_article_cap: cap }).where("id", "=", id).execute();
  const clear = async () => { for (const id of [tenantId, otherId]) await withTenant(t.db, id, (trx) => trx.deleteFrom("article_requests").execute()); };
  const ask = (topic: string, role: "owner" | "admin" | "editor" | "viewer" = "editor", over: { tenant?: string; now?: Date } = {}) =>
    requestArticle(t.db, { tenantId: over.tenant ?? tenantId, userId, role, topic, source: "custom", now: over.now ?? NOW });
  const insert = (status: string, requested_at: Date, topic = `Existing topic ${status} ${requested_at.getTime()}`) =>
    withTenant(t.db, tenantId, (trx) => trx.insertInto("article_requests").values({ tenant_id: tenantId, topic, topic_source: "custom", status, requested_at } as never).execute());

  beforeAll(async () => {
    t = await startTestDb(25980);
    tenantId = (await t.db.insertInto("tenants").values({ name: "Articles Brand" }).returning("id").executeTakeFirstOrThrow()).id;
    otherId = (await t.db.insertInto("tenants").values({ name: "Other Brand" }).returning("id").executeTakeFirstOrThrow()).id;
    userId = (await t.db.insertInto("users").values({ email: "ed@articles.test" }).returning("id").executeTakeFirstOrThrow()).id;
  }, 180_000);
  afterAll(async () => { await t.teardown(); });

  it("lets owner, admin and editor request, refuses a viewer, and records who asked", async () => {
    await clear();
    expect(await ask("A viewer tries to ask", "viewer")).toEqual({ status: "forbidden" });
    for (const [i, role] of (["owner", "admin", "editor"] as const).entries()) expect(await ask(`Topic from the ${role} number ${i}`, role)).toEqual({ status: "requested" });
    const rows = await fetchArticleRequests(t.db, tenantId);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.requestedBy === "ed@articles.test" && r.status === "requested")).toBe(true);
  });

  it("validates and normalises the topic", async () => {
    await clear();
    expect(await ask("short")).toEqual({ status: "invalid", code: "topic_short" });
    expect(await ask("x".repeat(201))).toEqual({ status: "invalid", code: "topic_long" });
    expect(await ask("bad\u0000character in the topic")).toEqual({ status: "invalid", code: "topic_invalid" });
    expect(await ask("  Spaces   and\ttabs\nin a topic  ")).toEqual({ status: "requested" });
    expect((await fetchArticleRequests(t.db, tenantId))[0]!.topic).toBe("Spaces and tabs in a topic");
  });

  it("stops at the monthly cap, and the cap resets with the month", async () => {
    await clear(); await setCap(tenantId, 2);
    expect((await ask("First article of the month")).status).toBe("requested");
    expect((await ask("Second article of the month")).status).toBe("requested");
    expect(await ask("Third article is over the cap")).toEqual({ status: "cap_reached" });
    expect(await fetchArticleUsage(t.db, tenantId, NOW)).toMatchObject({ used: 2, cap: 2, remaining: 0, monthLabel: "December 2026" });
    // the first of the next month: a new allowance
    expect((await ask("A January article request", "editor", { now: new Date("2027-01-01T00:00:01Z") })).status).toBe("requested");
  });

  it("counts waiting, being-written and written requests, but not failed or cancelled ones, and not last month's", async () => {
    await clear(); await setCap(tenantId, 3);
    await insert("failed", NOW); await insert("cancelled", NOW);
    await insert("done", new Date("2026-11-30T23:59:59Z")); // last month
    expect(await fetchArticleUsage(t.db, tenantId, NOW)).toMatchObject({ used: 0, remaining: 3 });
    await insert("requested", NOW); await insert("generating", NOW); await insert("done", NOW);
    expect(await fetchArticleUsage(t.db, tenantId, NOW)).toMatchObject({ used: 3, remaining: 0 });
    expect(await ask("No slots left this month")).toEqual({ status: "cap_reached" });
  });

  it("a cap of zero means no articles", async () => {
    await clear(); await setCap(tenantId, 0);
    expect(await ask("This brand has no allowance")).toEqual({ status: "cap_reached" });
    await setCap(tenantId, 4);
  });

  it("when several people take the last slot at once, exactly one gets it", async () => {
    await clear(); await setCap(tenantId, 1);
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => ask(`Concurrent topic number ${i} here`)));
    expect(results.filter((r) => r.status === "requested")).toHaveLength(1);
    expect(results.filter((r) => r.status === "cap_reached")).toHaveLength(5);
    expect(await fetchArticleRequests(t.db, tenantId)).toHaveLength(1);
    await setCap(tenantId, 4);
  });

  it("refuses the same waiting topic twice (any capitalisation), but allows it once the first is done", async () => {
    await clear();
    expect((await ask("Why student visas get rejected")).status).toBe("requested");
    expect(await ask("WHY STUDENT VISAS GET REJECTED")).toEqual({ status: "duplicate" });
    await withTenant(t.db, tenantId, (trx) => trx.updateTable("article_requests").set({ status: "done" }).execute());
    expect((await ask("Why student visas get rejected")).status).toBe("requested");
  });

  it("keeps each brand's requests and allowance separate", async () => {
    await clear(); await setCap(otherId, 1);
    await ask("Topic for the first brand");
    expect((await ask("Topic for the other brand", "editor", { tenant: otherId })).status).toBe("requested");
    expect(await fetchArticleRequests(t.db, otherId)).toHaveLength(1);
    expect((await fetchArticleUsage(t.db, otherId, NOW)).used).toBe(1);
  });

  it("suggests topics from the research, the tracked prompts and the keywords, mixed, skipping ones already requested", async () => {
    await clear();
    const run = (await withTenant(t.db, tenantId, (trx) => trx.insertInto("runs").values({ tenant_id: tenantId, cadence: "daily", trigger_source: "cron" }).returning("id").executeTakeFirstOrThrow())).id;
    await t.db.insertInto("tasks").values({ task_id: "ai-citation-setup-suggestion", tracker_id: "TSK-TEST-S", tier: "B", pillar: "GEO" }).onConflict((oc) => oc.column("task_id").doNothing()).execute();
    await withTenant(t.db, tenantId, async (trx) => {
      await trx.insertInto("findings").values({ tenant_id: tenantId, task_id: "ai-citation-setup-suggestion", run_id: run, finding_type: "ai_citation_setup_suggestion", severity: "info", first_seen_at: new Date(), last_seen_at: new Date(),
        detail: JSON.stringify({ nicheQueries: [{ query: "what changed in student visa rules for canada?" }, { query: "how will the aid formula change university funding?" }, { query: "x" }, { nope: 1 }, { query: "best strategies for phd graduates to find jobs" }, { query: "a fourth niche question to be cut off" }] }) }).execute();
      await trx.insertInto("tenant_properties").values([
        { tenant_id: tenantId, provider: "ai", property_type: "tracked_prompts", property_id: "Why are visa rejections rising in 2026, really?\nIs a GIFT City degree worth it?", verified_at: null },
        { tenant_id: tenantId, provider: "seo", property_type: "target_keywords", property_id: "UGC NET exam changes, NIRF ranking methodology", verified_at: null },
      ]).execute();
    });
    await ask("How will the aid formula change university funding?"); // already requested: must not be offered again

    const s = await fetchTopicSuggestions(t.db, tenantId);
    const topics = s.map((x) => x.topic);
    expect(topics).not.toContain("How will the aid formula change university funding?");
    expect(topics).not.toContain("x"); // too short to be a topic
    expect(s.map((x) => x.source)).toEqual(["research", "prompt", "keyword", "research", "prompt", "keyword", "research"]);
    expect(topics).toContain("Why are visa rejections rising in 2026, really?"); // comma-safe: a prompt with a comma stays whole
    expect(topics).toContain("NIRF ranking methodology");
    expect(topics.every((x) => /^[A-Z0-9]/.test(x))).toBe(true); // lowercase model output starts with a capital
    expect(topics).toContain("What changed in student visa rules for canada?");
    expect(s.filter((x) => x.source === "research").length).toBeLessThanOrEqual(3);
    expect(await fetchTopicSuggestions(t.db, otherId)).toEqual([]);
  });
});
