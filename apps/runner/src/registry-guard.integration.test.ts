import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "@3eo/db/src/test-db.js";
import { checkRegistryConsistency } from "./registry-guard.js";
import type { Logger } from "@3eo/tasks";
import type { RunnerConfig } from "./runner.js";
import type { TaskRegistry } from "./registry.js";

const mockLogger: Logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

// A registry entry's `module`/`prepareInput` are never read by this guard -
// it only inspects the keys - so a minimal stub is enough here.
function stubRegistry(keys: string[]): TaskRegistry {
  const registry: TaskRegistry = {};
  for (const key of keys) {
    registry[key] = { module: { steps: [] }, prepareInput: async () => ({}) } as never;
  }
  return registry;
}

describe("checkRegistryConsistency", () => {
  let testDb: TestDb;

  beforeAll(async () => {
    testDb = await startTestDb(25963);
  }, 180_000);

  afterAll(async () => {
    await testDb.teardown();
  });

  beforeEach(async () => {
    await testDb.db.deleteFrom("tasks").execute();
    vi.clearAllMocks();
  });

  it("stays silent when every registry key has a seeded row", async () => {
    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "seeded-task", tracker_id: "TSK-RG1", tier: "A", pillar: "SEO" })
      .execute();

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    await checkRegistryConsistency(testDb.db, stubRegistry(["seeded-task"]), {}, mockLogger);

    expect(mockLogger.error).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fires an alert for a registered-but-unreachable task - the actual recurring bug", async () => {
    await testDb.db
      .insertInto("tasks")
      .values({ task_id: "seeded-task", tracker_id: "TSK-RG2", tier: "A", pillar: "SEO" })
      .execute();

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchSpy);

    const config: RunnerConfig = {
      slackWebhookUrl: "https://slack.example.com/registry-guard",
      telegramBotToken: "test-bot-token",
      telegramChatId: "test-chat-id",
    };

    await checkRegistryConsistency(testDb.db, stubRegistry(["seeded-task", "orphan-task"]), config, mockLogger);

    expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining("orphan-task"));

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://slack.example.com/registry-guard",
      expect.objectContaining({ method: "POST", body: expect.stringContaining("orphan-task") })
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("telegram"),
      expect.objectContaining({ method: "POST", body: expect.stringContaining("orphan-task") })
    );

    vi.unstubAllGlobals();
  });
});
