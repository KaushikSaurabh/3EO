import { pathToFileURL } from "node:url";
import { createDb } from "@3eo/db";
import { runTick, defaultLogger, type RunTickResult } from "./runner.js";
import { buildClients } from "./clients.js";
import type { Logger } from "@3eo/tasks";

export const DEFAULT_INTERVAL_MS = 300_000; // 5 minutes

export interface RunnerLoopOptions {
  runTickFn: () => Promise<RunTickResult>;
  intervalMs?: number;
  logger?: Logger;
  signal?: AbortSignal;
  onShutdown?: () => Promise<void>;
}

export interface RunnerLoopInstance {
  stop: () => Promise<void>;
  promise: Promise<void>;
}

export function startRunnerLoop(options: RunnerLoopOptions): RunnerLoopInstance {
  const {
    runTickFn,
    intervalMs = DEFAULT_INTERVAL_MS,
    logger = defaultLogger,
    signal,
    onShutdown,
  } = options;

  let timerId: ReturnType<typeof setTimeout> | null = null;
  let isRunning = true;
  let shutdownDone = false;

  let resolveLoopPromise: () => void;
  const promise = new Promise<void>((resolve) => {
    resolveLoopPromise = resolve;
  });

  async function handleShutdown() {
    if (shutdownDone) return;
    shutdownDone = true;
    isRunning = false;

    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }

    if (onShutdown) {
      try {
        await onShutdown();
      } catch (err) {
        logger.error("[RUNNER LOOP SHUTDOWN ERROR]", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    resolveLoopPromise();
  }

  if (signal) {
    if (signal.aborted) {
      void handleShutdown();
    } else {
      signal.addEventListener("abort", () => {
        void handleShutdown();
      });
    }
  }

  async function tick() {
    if (!isRunning) return;

    try {
      const res = await runTickFn();
      logger.info(
        `[RUNNER TICK COMPLETE] processed: ${res.processedCount}, succeeded: ${res.succeededCount}, failed: ${res.failedCount}, skipped: ${res.skippedCount}`
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error(`[RUNNER LOOP ERROR] Tick execution failed: ${errMsg}`, {
        error: errMsg,
      });
    }

    if (!isRunning) return;

    timerId = setTimeout(() => {
      void tick();
    }, intervalMs);
  }

  // Schedule first tick immediately
  timerId = setTimeout(() => {
    void tick();
  }, 0);

  return {
    stop: async () => {
      await handleShutdown();
    },
    promise,
  };
}

export async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL environment variable is required");
    process.exit(1);
  }

  const rawInterval = process.env.RUNNER_INTERVAL_MS;
  let intervalMs = DEFAULT_INTERVAL_MS;
  if (rawInterval) {
    const parsed = parseInt(rawInterval, 10);
    if (!isNaN(parsed) && parsed > 0) {
      intervalMs = parsed;
    } else {
      console.warn(`[WARN] Invalid RUNNER_INTERVAL_MS value "${rawInterval}", defaulting to ${DEFAULT_INTERVAL_MS}ms`);
    }
  }

  const db = createDb(databaseUrl);

  const controller = new AbortController();

  const shutdown = async () => {
    controller.abort();
  };

  process.on("SIGINT", () => {
    console.log("\n[RUNNER LOOP] Received SIGINT, shutting down gracefully...");
    void shutdown();
  });

  process.on("SIGTERM", () => {
    console.log("\n[RUNNER LOOP] Received SIGTERM, shutting down gracefully...");
    void shutdown();
  });

  console.log(`[RUNNER LOOP STARTED] Checking for due tasks every ${intervalMs}ms...`);

  const clients = buildClients(process.env, defaultLogger);

  const loopInstance = startRunnerLoop({
    runTickFn: async () => {
      return runTick({
        db,
        config: {
          slackWebhookUrl: process.env.SLACK_WEBHOOK_URL,
          telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
          telegramChatId: process.env.TELEGRAM_CHAT_ID,
          heartbeatUrl: process.env.HEARTBEAT_URL,
        },
        clients,
      });
    },
    intervalMs,
    signal: controller.signal,
    onShutdown: async () => {
      await db.destroy();
      console.log("[RUNNER LOOP] Database pool closed. Goodbye!");
    },
  });

  await loopInstance.promise;
}

// See apps/runner/src/index.ts for why this isn't a plain string comparison -
// process.argv[1]'s backslash path never matches import.meta.url's encoded
// URL on Windows, which silently prevented main() from ever running here.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[RUNNER LOOP FATAL]", err);
    process.exit(1);
  });
}
