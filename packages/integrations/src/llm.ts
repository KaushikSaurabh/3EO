import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { LlmClient, LlmDraftResult } from "@3eo/tasks";

// Bump this when a newer Claude model should be the default - one line, not
// a scavenger hunt. Current as of Phase 2 (2026-09).
export const DEFAULT_MODEL = "claude-sonnet-5";

export function createLlmClient(
  apiKey: string,
  options?: {
    model?: string;
    lintScriptPath?: string;
    pythonBin?: string;
    maxAttempts?: number;
    fetchFn?: typeof fetch;
    execFileFn?: typeof import("node:child_process").execFile;
  }
): LlmClient {
  const model = options?.model ?? DEFAULT_MODEL;
  // Use path.resolve to get absolute path from repo root if relative
  const lintScriptPath =
    options?.lintScriptPath ?? path.resolve(process.cwd(), "scripts/ai_tell_lint.py");
  const pythonBin = options?.pythonBin ?? "python3";
  const defaultMaxAttempts = options?.maxAttempts ?? 3;
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  const rawExecFileFn = options?.execFileFn ?? execFile;
  const promisedExecFile = promisify(rawExecFileFn);

  return {
    async draftWithLintGate(
      prompt: string,
      maxAttempts?: number
    ): Promise<LlmDraftResult> {
      const attemptsLimit = maxAttempts ?? defaultMaxAttempts;

      let attempts = 0;
      let lastLintOutput = "";
      let lastContent = "";

      while (attempts < attemptsLimit) {
        attempts++;

        let currentPrompt = prompt;
        if (attempts > 1 && lastLintOutput) {
          currentPrompt += `\n\nPrevious attempt failed linting with the following output. Please fix these issues:\n${lastLintOutput}`;
        }

        const res = await fetchFn("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            messages: [{ role: "user", content: currentPrompt }],
          }),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(
            `Anthropic API failed (${res.status}): ${errText}`
          );
        }

        const data = await (res.json() as Promise<any>);
        // Claude Messages API response shape: content is an array of blocks.
        const contentText = data.content?.[0]?.text ?? "";
        lastContent = contentText;

        const tmpFilePath = path.join(
          os.tmpdir(),
          `${crypto.randomUUID()}.md`
        );

        await fs.writeFile(tmpFilePath, contentText, "utf8");

        try {
          const { stdout } = await promisedExecFile(pythonBin, [lintScriptPath, tmpFilePath]);
          lastLintOutput = stdout as string;

          const match = lastLintOutput.match(/(\d+)\s+high-severity tell\(s\)/);
          const highCount = match ? parseInt(match[1], 10) : 0;

          if (highCount === 0) {
            return {
              content: contentText,
              attempts,
              lintPassed: true,
              lintOutput: lastLintOutput,
            };
          }
        } finally {
          await fs.unlink(tmpFilePath).catch(() => {});
        }
      }

      return {
        content: lastContent,
        attempts,
        lintPassed: false,
        lintOutput: lastLintOutput,
      };
    },
  };
}
