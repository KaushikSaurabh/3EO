import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../../../../packages/db/src/test-db.js";
import { withTenant } from "../../../../packages/db/src/client.js";
import { cancelArticleRequest, fetchArticleRequests, fetchArticleUsage, fetchTopicSuggestions, requestArticle, retryArticleRequest } from "./article-requests";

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

  describe("cancel and retry", () => {
    const first = async () => (await fetchArticleRequests(t.db, tenantId))[0]!;
    const cancel = (id: string, role: "owner" | "admin" | "editor" | "viewer" = "editor", tenant = tenantId) => cancelArticleRequest(t.db, { tenantId: tenant, role, requestId: id });
    const retry = (id: string, role: "owner" | "admin" | "editor" | "viewer" = "editor", now = NOW) => retryArticleRequest(t.db, { tenantId, role, requestId: id, now });
    const setStatus = (id: string, status: string) => withTenant(t.db, tenantId, (trx) => trx.updateTable("article_requests").set({ status } as never).where("id", "=", id).execute());

    it("cancels a waiting request and gives its slot back", async () => {
      await clear(); await setCap(tenantId, 1);
      await ask("A request that will be cancelled");
      const r = await first();
      expect(await ask("Blocked while the slot is taken")).toEqual({ status: "cap_reached" });
      expect(await cancel(r.id)).toEqual({ status: "cancelled" });
      expect((await fetchArticleUsage(t.db, tenantId, NOW)).used).toBe(0);
      expect((await ask("Fits now that the slot is free")).status).toBe("requested");
      await setCap(tenantId, 4);
    });

    it("cannot cancel a request that has started, finished or failed, and a viewer cannot cancel", async () => {
      await clear();
      await ask("A request in several states");
      const r = await first();
      expect(await cancel(r.id, "viewer")).toEqual({ status: "forbidden" });
      for (const s of ["generating", "done", "failed", "cancelled"]) { await setStatus(r.id, s); expect(await cancel(r.id)).toEqual({ status: "not_allowed" }); }
      expect(await cancel("00000000-0000-4000-8000-000000000000")).toEqual({ status: "not_found" });
    });

    it("does not hang behind the runner's row lock: it gives up quickly and says the request has already started", async () => {
      await clear();
      await ask("A request the runner is writing right now");
      const r = await first();
      // The runner's step is one transaction that has already moved the row to "generating" but not committed it.
      await withTenant(t.db, tenantId, async (holder) => {
        await holder.updateTable("article_requests").set({ status: "generating" }).where("id", "=", r.id).execute();
        const started = Date.now();
        expect(await cancel(r.id)).toEqual({ status: "not_allowed" });
        expect(Date.now() - started).toBeLessThan(8000); // ~2s lock timeout, never the 2 minute statement limit
      });
      expect((await first()).status).toBe("generating"); // the holder committed; the cancel changed nothing
    });

    it("cannot touch another brand's request (cancel or retry)", async () => {
      await clear();
      await ask("Belongs to the other brand", "editor", { tenant: otherId });
      const theirs = (await fetchArticleRequests(t.db, otherId))[0]!;
      expect(await cancel(theirs.id, "owner", tenantId)).toEqual({ status: "not_found" });
      await withTenant(t.db, otherId, (trx) => trx.updateTable("article_requests").set({ status: "failed" }).execute());
      expect(await retry(theirs.id)).toEqual({ status: "not_found" });
      expect((await fetchArticleRequests(t.db, otherId))[0]!.status).toBe("failed");
    });

    it("retries only a failed request, takes a fresh slot, and clears the old error", async () => {
      await clear(); await setCap(tenantId, 1);
      await ask("A request that failed once");
      const r = await first();
      expect(await retry(r.id)).toEqual({ status: "not_allowed" }); // still waiting
      await withTenant(t.db, tenantId, (trx) => trx.updateTable("article_requests").set({ status: "failed", error: "provider is down", finished_at: new Date() }).execute());
      expect((await fetchArticleUsage(t.db, tenantId, NOW)).used).toBe(0); // failure used nothing
      expect(await retry(r.id, "viewer")).toEqual({ status: "forbidden" });
      expect(await retry(r.id)).toEqual({ status: "retried" });
      const after = await first();
      expect(after).toMatchObject({ status: "requested", error: null });
      expect((await fetchArticleUsage(t.db, tenantId, NOW)).used).toBe(1);
      await setCap(tenantId, 4);
    });

    it("refuses a retry when the allowance is used up, or the same topic is already waiting", async () => {
      await clear(); await setCap(tenantId, 1);
      await ask("Failed then the slot is taken");
      const r = await first();
      await setStatus(r.id, "failed");
      await ask("Something else took the only slot");
      expect(await retry(r.id)).toEqual({ status: "cap_reached" });
      await setCap(tenantId, 4);
      await ask("Failed then the slot is taken"); // the same topic is waiting again
      expect(await retry(r.id)).toEqual({ status: "duplicate" });
    });

    it("a retry counts in the month it is made, not the month it first failed", async () => {
      await clear(); await setCap(tenantId, 1);
      await insert("failed", new Date("2026-11-20T10:00:00Z"), "Failed last month and retried now");
      const r = await first();
      expect(await retry(r.id)).toEqual({ status: "retried" });
      expect((await fetchArticleUsage(t.db, tenantId, NOW)).used).toBe(1); // counted this month
      await setCap(tenantId, 4);
    });

    it("two retries of the last slot at once: exactly one wins", async () => {
      await clear(); await setCap(tenantId, 1);
      await insert("failed", NOW, "First failed topic here"); await insert("failed", NOW, "Second failed topic here");
      const ids = (await fetchArticleRequests(t.db, tenantId)).map((x) => x.id);
      const results = await Promise.all(ids.map((id) => retry(id)));
      expect(results.filter((x) => x.status === "retried")).toHaveLength(1);
      expect(results.filter((x) => x.status === "cap_reached")).toHaveLength(1);
      await setCap(tenantId, 4);
    });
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
    expect(s.map((x) => x.source)).toEqual(["research", "prompt", "keyword", "research", "prompt", "keyword"]); // 2 per source
    expect(topics).toContain("Why are visa rejections rising in 2026, really?"); // comma-safe: a prompt with a comma stays whole
    expect(topics).toContain("NIRF ranking methodology");
    expect(topics.every((x) => /^[A-Z0-9]/.test(x))).toBe(true); // lowercase model output starts with a capital
    expect(topics).toContain("What changed in student visa rules for canada?");
    expect(s.filter((x) => x.source === "research").length).toBeLessThanOrEqual(2);
    expect(await fetchTopicSuggestions(t.db, otherId)).toEqual([]);
  });

  it("leads with real searches where the site already appears, labelled with the numbers, most impressions first", async () => {
    await clear();
    const run = (await withTenant(t.db, tenantId, (trx) => trx.insertInto("runs").values({ tenant_id: tenantId, cadence: "weekly", trigger_source: "cron" }).returning("id").executeTakeFirstOrThrow())).id;
    await t.db.insertInto("tasks").values({ task_id: "gsc-query-opportunities", tracker_id: "TSK-TEST-GQ", tier: "A", pillar: "SEO" }).onConflict((oc) => oc.column("task_id").doNothing()).execute();
    const finding = (query: string, impressions: number, position: number, resolved = false) => ({
      tenant_id: tenantId, task_id: "gsc-query-opportunities", run_id: run, finding_type: "search_query_opportunity", severity: "info",
      first_seen_at: new Date(), last_seen_at: new Date(), resolved_at: resolved ? new Date() : null,
      detail: JSON.stringify({ query, impressions, position, clicks: 1, ctr: 0.01, question: false }),
    });
    await withTenant(t.db, tenantId, (trx) => trx.insertInto("findings").values([
      finding("nirf ranking 2026", 1200, 9.46), finding("ugc net syllabus", 5400, 12.04), finding("naac grading system", 300, 18),
      finding("a fourth search query", 100, 20), finding("resolved search query", 99999, 8, true),
    ] as never).execute());

    const s = await fetchTopicSuggestions(t.db, tenantId);
    const search = s.filter((x) => x.source === "search");
    expect(s[0]!.source).toBe("search"); // real search data leads
    expect(search.map((x) => x.topic)).toEqual(["Ugc net syllabus", "Nirf ranking 2026", "Naac grading system"]); // top 3 by impressions, resolved one excluded
    expect(search[0]!.label).toBe("From a search where your site already appears (5,400 impressions, average position 12.0)");
    expect(search[1]!.label).toContain("(1,200 impressions, average position 9.5)");
    expect(search.map((x) => x.topic)).not.toContain("Resolved search query");

    // once requested, a suggested search is not offered again
    await requestArticle(t.db, { tenantId, userId, role: "editor", topic: "Ugc net syllabus", source: "suggested", now: NOW });
    expect((await fetchTopicSuggestions(t.db, tenantId)).filter((x) => x.source === "search").map((x) => x.topic)).toEqual(["Nirf ranking 2026", "Naac grading system", "A fourth search query"]);
    expect((await fetchTopicSuggestions(t.db, otherId)).filter((x) => x.source === "search")).toEqual([]);
  });
});
