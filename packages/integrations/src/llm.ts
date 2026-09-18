import * as os from "node:os";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import * as crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { LlmClient, LlmDraftResult } from "@3eo/tasks";
import { validateDnsAndIp } from "./crawler.js";
import { lintContentStructure, validateNoFabrication } from "./content-structure-lint.js";

// describeImage's imageUrl comes from a crawled page (image-alt-audit's
// findings, resolved by alt-text-generation) - an attacker-influenced <img
// src> could point at localhost or a cloud metadata endpoint, and this
// function runs server-side, so a naive fetch(imageUrl) is a real SSRF
// vector (flagged by security review 2026-09-16 on the gemini branch below,
// which self-fetches the image; Groq's image_url path has the SAME provider
// fetch it, not us, so it isn't this server's SSRF surface). Reuses
// crawler.ts's validateDnsAndIp (same private-IP/metadata blocklist) but
// deliberately skips its same-origin check - unlike a crawl, a legitimate
// image is routinely cross-origin (a CDN subdomain), so same-origin would
// reject real images, not just attacks. Manual redirect handling mirrors
// the exact bug class already caught once in crawler.ts's own robots.txt
// fetch: a plain `redirect: "follow"` lets a redirect to a private IP
// sail through unvalidated.
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // matches Groq's own documented image-URL limit

async function fetchImageSafely(
  imageUrl: string,
  fetchFn: typeof fetch,
  dnsResolver?: (host: string) => Promise<string[]>,
  maxRedirects = 5
): Promise<{ mimeType: string; base64Data: string }> {
  let currentUrl = imageUrl;

  for (let hop = 0; ; hop++) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`describeImage: unsupported image URL scheme "${parsed.protocol}"`);
    }
    if (!(await validateDnsAndIp(parsed.hostname, dnsResolver))) {
      throw new Error(`describeImage: image URL resolves to a private/reserved address, refusing to fetch: ${currentUrl}`);
    }

    const res = await fetchFn(currentUrl, { redirect: "manual" });

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`describeImage: redirect from ${currentUrl} had no Location header`);
      if (hop >= maxRedirects) throw new Error(`describeImage: too many redirects fetching image (>${maxRedirects})`);
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Failed to fetch image from ${currentUrl}: ${res.status}`);
    }
    const mimeType = res.headers.get("content-type") || "";
    if (!mimeType.startsWith("image/")) {
      throw new Error(`Fetched URL did not return an image content-type: ${mimeType}`);
    }
    const contentLength = Number(res.headers.get("content-length"));
    if (contentLength && contentLength > MAX_IMAGE_BYTES) {
      throw new Error(`describeImage: image at ${currentUrl} exceeds ${MAX_IMAGE_BYTES} bytes`);
    }
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      throw new Error(`describeImage: image at ${currentUrl} exceeds ${MAX_IMAGE_BYTES} bytes`);
    }
    return { mimeType, base64Data: Buffer.from(arrayBuffer).toString("base64") };
  }
}

// Bump this when a newer Claude model should be the default - one line, not
// a scavenger hunt. Current as of Phase 2 (2026-09).
export const DEFAULT_MODEL = "claude-sonnet-5";

type ProviderConfig = {
  name: string;
  defaultModel: string;
  // A function, not a fixed string - Gemini embeds the model id in the URL
  // path itself (models/{model}:generateContent), unlike Anthropic/Groq
  // where the endpoint is constant and model only appears in the body.
  endpoint: (model: string) => string;
  buildHeaders: (apiKey: string) => Record<string, string>;
  // Last resort only - a query-string secret lands in server/proxy access
  // logs and referrer headers far more readily than a header does (a real
  // security-review finding, not a hypothetical - Gemini was wired this
  // way briefly before switching to its own x-goog-api-key header). Check
  // for a header-based alternative first; every provider in this map uses
  // one as of 2026-09, so this hook is currently unused but kept for a
  // future provider that genuinely has no header option.
  buildAuthedUrl?: (url: string, apiKey: string) => string;
  buildBody: (model: string, prompt: string) => string;
  extractText: (data: any) => string;
};

const PROVIDERS: Record<"anthropic" | "groq" | "openai" | "gemini", ProviderConfig> = {
  anthropic: {
    name: "Anthropic",
    defaultModel: DEFAULT_MODEL,
    endpoint: () => "https://api.anthropic.com/v1/messages",
    buildHeaders: (apiKey) => ({
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    }),
    buildBody: (model, prompt) => JSON.stringify({
      model,
      max_tokens: 4096,
      messages: [{ role: "user", content: prompt }],
    }),
    extractText: (data) => data.content?.[0]?.text ?? "",
  },
  groq: {
    name: "Groq",
    // llama-3.3-70b-versatile is gone from Groq's real model list as of
    // 2026-09-09 (confirmed live via GET /openai/v1/models against a real
    // account, not docs - a genuine 404 model_not_found surfaced this, not
    // a guess). openai/gpt-oss-120b is the closest current match to the
    // original "quality over raw speed" intent - a plain chat-completions
    // model (same extraction/response shape as every other provider here),
    // not groq/compound, which does its own internal tool-calling and may
    // not return a plain choices[0].message.content string.
    defaultModel: "openai/gpt-oss-120b",
    endpoint: () => "https://api.groq.com/openai/v1/chat/completions",
    buildHeaders: (apiKey) => ({
      "Authorization": `Bearer ${apiKey}`,
      "content-type": "application/json",
    }),
    buildBody: (model, prompt) => JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
    }),
    extractText: (data) => data.choices?.[0]?.message?.content ?? "",
  },
  openai: {
    name: "OpenAI",
    defaultModel: "gpt-6-astra",
    endpoint: () => "https://api.openai.com/v1/chat/completions",
    buildHeaders: (apiKey) => ({
      "Authorization": `Bearer ${apiKey}`,
      "content-type": "application/json",
    }),
    buildBody: (model, prompt) => JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
    }),
    extractText: (data) => data.choices?.[0]?.message?.content ?? "",
  },
  gemini: {
    name: "Gemini",
    defaultModel: "gemini-3.8-flash",
    endpoint: (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    // Header auth (x-goog-api-key), not the ?key= query-string form - a
    // query-string secret ends up in server/proxy access logs and referrer
    // headers far more readily than a header does. Confirmed current and
    // preferred in Google's own docs (ai.google.dev/gemini-api/docs/api-key) -
    // their curl examples don't show ?key= at all anymore.
    buildHeaders: (apiKey) => ({
      "x-goog-api-key": apiKey,
      "content-type": "application/json",
    }),
    buildBody: (_model, prompt) => JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
    }),
    extractText: (data) => data.candidates?.[0]?.content?.parts?.[0]?.text ?? "",
  }
};

export function createLlmClient(
  apiKey: string,
  options?: {
    provider?: "anthropic" | "groq" | "openai" | "gemini";
    model?: string;
    lintScriptPath?: string;
    pythonBin?: string;
    maxAttempts?: number;
    fetchFn?: typeof fetch;
    execFileFn?: typeof import("node:child_process").execFile;
    dnsResolver?: (host: string) => Promise<string[]>;
  }
): LlmClient {
  const providerKey = options?.provider ?? "anthropic";
  const provider = PROVIDERS[providerKey];
  const dnsResolver = options?.dnsResolver;
  
  // Keep the explicit DEFAULT_MODEL fallback specifically for anthropic if we change it dynamically,
  // though using provider.defaultModel handles it cleanly.
  // `|| ` not `?? ` deliberately: an unset LLM_MODEL_* env var reaches here
  // as "" (clients.ts passes it straight through), and "" is not nullish -
  // `??` would silently ship an empty model id to the real API. Found by
  // actually running blog-post-draft end to end (2026-09-12), not review.
  const model = options?.model || (providerKey === "anthropic" ? DEFAULT_MODEL : provider.defaultModel);
  // Use path.resolve to get absolute path from repo root if relative
  const lintScriptPath =
    options?.lintScriptPath ?? path.resolve(process.cwd(), "scripts/ai_tell_lint.py");
  const pythonBin = options?.pythonBin ?? "python3";
  const defaultMaxAttempts = options?.maxAttempts ?? 3;
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  const rawExecFileFn = options?.execFileFn ?? execFile;
  const promisedExecFile = promisify(rawExecFileFn);

  return {
    async draftWithLintGate(prompt: string, maxAttempts?: number, options?: { checkArticleStructure?: boolean; allowedFaqQuestions?: string[] }): Promise<LlmDraftResult> {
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

        const resolvedUrl = provider.endpoint(model);
        const url = provider.buildAuthedUrl
          ? provider.buildAuthedUrl(resolvedUrl, apiKey)
          : resolvedUrl;
        const res = await fetchFn(url, {
          method: "POST",
          headers: provider.buildHeaders(apiKey),
          body: provider.buildBody(model, currentPrompt),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          throw new Error(
            `${provider.name} API failed (${res.status}): ${errText}`
          );
        }

        const data = await (res.json() as Promise<any>);
        const contentText = provider.extractText(data);
        lastContent = contentText;

        const tmpFilePath = path.join(
          os.tmpdir(),
          `${crypto.randomUUID()}.md`
        );

        await fs.writeFile(tmpFilePath, contentText, "utf8");

        try {
          const { stdout } = await promisedExecFile(pythonBin, [lintScriptPath, tmpFilePath]);
          let tellLintOutput = stdout as string;

          const match = tellLintOutput.match(/(\d+)\s+high-severity tell\(s\)/);
          const highCount = match ? parseInt(match[1], 10) : 0;

          let aiTellPassed = highCount === 0;
          let structuralPassed = true;
          let structureLintOutput = "";

          if (options?.checkArticleStructure) {
            // For structured JSON output, we want to parse out the body to lint it.
            // If it's not JSON or doesn't have a body, we just lint the whole text.
            let textToLint = contentText;
            let parsedJson: Record<string, unknown> | null = null;
            try {
              const parsed = JSON.parse(contentText);
              if (parsed && typeof parsed === "object") {
                parsedJson = parsed;
              }
              if (parsed && typeof parsed.body === 'string') {
                textToLint = parsed.body;
              }
            } catch (e) {
              // Not JSON, just use raw text
            }

            const allViolations = [...lintContentStructure(textToLint).violations];
            // Checked separately from lintContentStructure's markdown-shape rules:
            // this verifies the JSON-level no-fabrication instructions (omit
            // hero/author, faq questions must be real GSC queries) were actually
            // followed, not just requested in the prompt - the LLM disobeying an
            // instruction is a real failure mode, not a hypothetical one.
            if (parsedJson) {
              allViolations.push(...validateNoFabrication(parsedJson, options?.allowedFaqQuestions ?? []));
            }

            if (allViolations.length > 0) {
              structuralPassed = false;
              structureLintOutput = "Structural Violations:\n" + allViolations.map(v => "- " + v).join("\n") + "\n";
            }
          }

          lastLintOutput = tellLintOutput;
          if (structureLintOutput) {
            lastLintOutput = structureLintOutput + "\n" + tellLintOutput;
          }

          if (aiTellPassed && structuralPassed) {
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
    ...(providerKey === "groq" || providerKey === "gemini" ? {
      async describeImage(imageUrl: string, instructions: string = "Describe this image."): Promise<{ content: string }> {
        if (providerKey === "groq") {
          // Vision-capable model id, per docs "qwen/qwen3.6-27b"
          const visionModel = "qwen/qwen3.6-27b";
          const resolvedUrl = provider.endpoint(visionModel);
          const url = provider.buildAuthedUrl
            ? provider.buildAuthedUrl(resolvedUrl, apiKey)
            : resolvedUrl;
            
          const body = JSON.stringify({
            model: visionModel,
            messages: [{ 
              role: "user", 
              content: [ 
                { type: "text", text: instructions }, 
                { type: "image_url", image_url: { url: imageUrl } } 
              ] 
            }]
          });
          
          const res = await fetchFn(url, {
            method: "POST",
            headers: provider.buildHeaders(apiKey),
            body,
          });
          
          if (!res.ok) {
            const errText = await res.text().catch(() => "");
            throw new Error(`Groq API failed (${res.status}): ${errText}`);
          }
          
          const data = await (res.json() as Promise<any>);
          return { content: provider.extractText(data) };
        } else if (providerKey === "gemini") {
          const { mimeType, base64Data } = await fetchImageSafely(imageUrl, fetchFn, dnsResolver);

          const resolvedUrl = provider.endpoint(model);
          const url = provider.buildAuthedUrl
            ? provider.buildAuthedUrl(resolvedUrl, apiKey)
            : resolvedUrl;
            
          const body = JSON.stringify({
            contents: [{ 
              parts: [ 
                { text: instructions }, 
                { inline_data: { mime_type: mimeType, data: base64Data } } 
              ] 
            }]
          });
          
          const res = await fetchFn(url, {
            method: "POST",
            headers: provider.buildHeaders(apiKey),
            body,
          });
          
          if (!res.ok) {
            const errText = await res.text().catch(() => "");
            throw new Error(`Gemini API failed (${res.status}): ${errText}`);
          }
          
          const data = await (res.json() as Promise<any>);
          return { content: provider.extractText(data) };
        }
        
        throw new Error("unreachable");
      }
    } : {})

  };
}
