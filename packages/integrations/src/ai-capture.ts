import type { AiCaptureClient, AiCaptureOptions, AiCaptureResult, AiCitation, DataforseoClient } from "@3eo/tasks";

// AI-answer capture for ai-citation-tracking. Two sources behind one call:
//  - DataForSEO "LLM Responses" (API, no logged-in browser needed): ChatGPT, Claude, Perplexity.
//  - Browser capture over CDP (needs a persistent Chrome and CDP_CAPTURE_URL): everything else
//    (Google AI Mode, Copilot, Grok), and a fallback when DataForSEO is not configured.
// Decision 2026-09-27 (UI_PRODUCTIZATION_PLAN.md, section 6): DataForSEO is the primary path.
// DataForSEO stays in SANDBOX until Johnny says otherwise: sandbox returns dummy answers, free.

export interface DataforseoRoute {
  /** The path segment in /ai_optimization/{path}/llm_responses/live. */
  path: "chat_gpt" | "claude" | "perplexity" | "gemini";
  /** Base model name; DataForSEO resolves the latest version. */
  model: string;
}

// Our platform ids (tenant setting ai/tracked_platforms) -> DataForSEO endpoint + model.
// Models are the defaults to confirm against each platform's models endpoint before going live.
export const DATAFORSEO_ROUTES: Record<string, DataforseoRoute> = {
  chatgpt: { path: "chat_gpt", model: "gpt-5-mini" },
  claude: { path: "claude", model: "claude-haiku-4-5" },
  perplexity: { path: "perplexity", model: "sonar" },
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

const asRecord = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);

/**
 * Pure: one DataForSEO `tasks[0].result[0]` -> the capture shape the tracking task reads.
 * Citations are the links the answer itself cites (annotations); if the model cited none, the pages it
 * searched (search_results) stand in. Tolerant by design: a missing field yields empty text or an empty
 * list, never a throw, because the sandbox and different platforms return different amounts of detail.
 */
export function parseLlmResult(result: unknown): Omit<AiCaptureResult, "costUsd"> {
  const r = asRecord(result) ?? {};
  const texts: string[] = [];
  const cited: Array<{ url: string; title?: string }> = [];

  for (const item of asArray(r.items)) {
    const it = asRecord(item);
    if (!it || it.type !== "message") continue;
    for (const section of asArray(it.sections)) {
      const s = asRecord(section);
      if (!s) continue;
      const text = str(s.text);
      if (text && (s.type === undefined || s.type === "text")) texts.push(text);
      for (const a of asArray(s.annotations)) {
        const ann = asRecord(a);
        const url = ann && str(ann.url);
        if (url) cited.push({ url, title: str(ann!.title) });
      }
    }
  }

  const searched = asArray(r.search_results).flatMap((x) => {
    const sr = asRecord(x);
    const url = sr && str(sr.url);
    return url ? [{ url, title: str(sr!.title) }] : [];
  });

  const source = cited.length > 0 ? cited : searched;
  const seen = new Set<string>();
  const citations: AiCitation[] = [];
  for (const c of source) {
    if (seen.has(c.url)) continue;
    seen.add(c.url);
    citations.push({ url: c.url, domain: hostOf(c.url), title: c.title, citationIndex: citations.length + 1 });
  }

  return {
    textContent: texts.join("\n\n"),
    rawOutput: result,
    webQueries: asArray(r.fan_out_queries).filter((q): q is string => typeof q === "string"),
    citations,
    modelVersion: str(r.model_name),
  };
}

export interface AiCaptureDeps {
  dataforseo?: Pick<DataforseoClient, "llmResponse">;
  /** Browser capture provider (the existing CDP one), when a Chrome is available. */
  cdp?: { run(platform: string, prompt: string, options?: AiCaptureOptions): Promise<AiCaptureResult> };
  /** Override the platform routes (tests, or a model change). */
  routes?: Record<string, DataforseoRoute>;
}

/** Routes each platform to the capture path that can serve it. Unservable platforms fail loudly. */
export function createAiCapture(deps: AiCaptureDeps): AiCaptureClient {
  const routes = deps.routes ?? DATAFORSEO_ROUTES;
  const viaApi = (platform: string) => !!deps.dataforseo && platform in routes;
  const supports = (platform: string) => viaApi(platform) || !!deps.cdp;

  return {
    supports,
    async run(platform, prompt, options) {
      if (viaApi(platform)) {
        const route = routes[platform]!;
        const { data, costUsd } = await deps.dataforseo!.llmResponse(route.path, prompt, { model: route.model, webSearch: options?.webSearch ?? true });
        return { ...parseLlmResult(data), costUsd };
      }
      if (deps.cdp) return deps.cdp.run(platform, prompt, options);
      throw new Error(
        `${platform}: no capture path available. ChatGPT, Claude and Perplexity need DataForSEO configured; ` +
        `Google AI Mode, Copilot and Grok need a browser capture (CDP_CAPTURE_URL).`
      );
    },
  };
}
