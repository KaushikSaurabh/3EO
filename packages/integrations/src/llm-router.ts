import type { LintProfile, LlmClient, LlmDraftResult } from "@3eo/tasks";

export interface LlmRouterEntry {
  /** Provider name for logging/test-result labeling only - not read by the
   * router itself, which just calls each entry's client in order. */
  name: string;
  client: LlmClient;
}

export type LlmRouterPolicy = "fixed" | "rotate";

/**
 * Wraps multiple LlmClients behind the single LlmClient interface, so
 * anywhere ctx.clients.llm is used, a caller doesn't know or care whether
 * it's one provider or several. Two real behaviors, not a speculative
 * plugin system:
 *
 * - "fixed" (default): always try entries in the given order. Use this to
 *   express priority - put the provider you actually want as primary
 *   first, others as fallback. This is what "auto best choose" means here:
 *   the order you configure IS the choice, not a scored heuristic - a real
 *   quality/cost-aware chooser needs usage data this project doesn't have
 *   yet (ponytail: add one when there's real data to tune it against).
 * - "rotate": round-robin across entries per call, for spreading load
 *   across rate limits / cost centers rather than always hitting the same
 *   provider first.
 *
 * Fallback only triggers on a provider-level failure (network error, non-2xx
 * response, timeout) - never on a `lintPassed: false` result, which is a
 * valid, already-retried outcome from inside that provider's own
 * draftWithLintGate, not a signal the provider itself is broken.
 */
export function createLlmRouter(
  entries: LlmRouterEntry[],
  policy: LlmRouterPolicy = "fixed"
): LlmClient {
  if (entries.length === 0) {
    throw new Error("createLlmRouter: at least one provider entry is required");
  }

  let rotateIndex = 0;

  return {
    async draftWithLintGate(prompt: string, maxAttempts?: number, options?: { profile?: LintProfile }): Promise<LlmDraftResult> {
      const order =
        policy === "rotate"
          ? [...entries.slice(rotateIndex), ...entries.slice(0, rotateIndex)]
          : entries;

      if (policy === "rotate") {
        rotateIndex = (rotateIndex + 1) % entries.length;
      }

      const failures: string[] = [];
      for (const entry of order) {
        try {
          return await entry.client.draftWithLintGate(prompt, maxAttempts, options);
        } catch (err) {
          failures.push(`${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      throw new Error(
        `createLlmRouter: all ${entries.length} provider(s) failed.\n${failures.join("\n")}`
      );
    },

    async describeImage(imageUrl: string, instructions?: string): Promise<{ content: string }> {
      const order =
        policy === "rotate"
          ? [...entries.slice(rotateIndex), ...entries.slice(0, rotateIndex)]
          : entries;

      if (policy === "rotate") {
        rotateIndex = (rotateIndex + 1) % entries.length;
      }

      const failures: string[] = [];
      for (const entry of order) {
        if (!entry.client.describeImage) {
          failures.push(`${entry.name}: vision not supported (describeImage missing)`);
          continue;
        }
        try {
          return await entry.client.describeImage(imageUrl, instructions);
        } catch (err) {
          failures.push(`${entry.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      throw new Error(
        `createLlmRouter: all ${entries.length} provider(s) failed.\n${failures.join("\n")}`
      );
    },
  };
}

export interface LlmProviderTestResult {
  provider: string;
  success: boolean;
  latencyMs: number;
  error?: string;
}

/**
 * One real, minimal call per configured provider - proves the API key,
 * endpoint, and response parsing actually work end to end, not just that a
 * client object was constructed. Goes through the real draftWithLintGate
 * path deliberately (not a bypassed "ping") - a broken lint-script
 * dependency is exactly as real a deployment problem as a bad API key, and
 * this is the one place an operator finds out about either before a task
 * schedule does.
 */
export async function testLlmProviders(entries: LlmRouterEntry[]): Promise<LlmProviderTestResult[]> {
  return Promise.all(
    entries.map(async (entry) => {
      const start = Date.now();
      try {
        await entry.client.draftWithLintGate("Reply with the single word: ok", 1);
        return { provider: entry.name, success: true, latencyMs: Date.now() - start };
      } catch (err) {
        return {
          provider: entry.name,
          success: false,
          latencyMs: Date.now() - start,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
  );
}
