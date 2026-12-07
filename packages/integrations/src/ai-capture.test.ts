import { describe, expect, it, vi } from "vitest";
import { createAiCapture, parseLlmResult, DATAFORSEO_ROUTES } from "./ai-capture.js";
import { createDataforseoClient } from "./dataforseo.js";
import type { RateLimiter } from "./rate-limiter.js";

// Shape taken from DataForSEO's documented response for ai_optimization/chat_gpt/llm_responses/live.
const RESULT = {
  model_name: "gpt-4.1-mini-2025-04-14",
  input_tokens: 8174, output_tokens: 476, money_spent: 0.0290312,
  items: [{ type: "message", sections: [{
    type: "text",
    text: "Student visa rejections rose in 2026.",
    annotations: [
      { title: "Visa report", url: "https://www.edunews.today/policy/visa", start_index: 0, end_index: 10 },
      { title: "Same page again", url: "https://www.edunews.today/policy/visa", start_index: 11, end_index: 20 },
      { title: "ThePrint", url: "https://theprint.in/education/x", start_index: 21, end_index: 30 },
    ],
  }] }],
  fan_out_queries: ["student visa rejections 2026"],
  search_results: [{ title: "Other", url: "https://other.test/a", date: "2026-10-30", snippet: "..." }],
};

describe("parseLlmResult", () => {
  it("maps the answer, the cited links (deduped, www stripped, numbered), the web queries and the model", () => {
    const r = parseLlmResult(RESULT);
    expect(r.textContent).toBe("Student visa rejections rose in 2026.");
    expect(r.citations).toEqual([
      { url: "https://www.edunews.today/policy/visa", domain: "edunews.today", title: "Visa report", citationIndex: 1 },
      { url: "https://theprint.in/education/x", domain: "theprint.in", title: "ThePrint", citationIndex: 2 },
    ]);
    expect(r.webQueries).toEqual(["student visa rejections 2026"]);
    expect(r.modelVersion).toBe("gpt-4.1-mini-2025-04-14");
    expect(r.rawOutput).toBe(RESULT);
  });

  it("falls back to the pages the model searched when it cited nothing", () => {
    const r = parseLlmResult({ ...RESULT, items: [{ type: "message", sections: [{ type: "text", text: "answer", annotations: [] }] }] });
    expect(r.citations.map((c) => c.domain)).toEqual(["other.test"]);
  });

  it("joins several text sections and ignores non-message items such as reasoning", () => {
    const r = parseLlmResult({ items: [
      { type: "reasoning", sections: [{ type: "summary_text", text: "thinking" }] },
      { type: "message", sections: [{ type: "text", text: "one" }, { type: "text", text: "two" }] },
    ] });
    expect(r.textContent).toBe("one\n\ntwo");
  });

  it.each([[null], [undefined], [{}], ["junk"], [{ items: "nope", search_results: 5, fan_out_queries: [1, "q"] }]])("is tolerant of a thin or odd response %#", (input) => {
    const r = parseLlmResult(input);
    expect(r.textContent).toBe("");
    expect(r.citations).toEqual([]);
    expect(Array.isArray(r.webQueries)).toBe(true);
  });

  it("keeps an unparseable URL out of the domain instead of throwing", () => {
    const r = parseLlmResult({ items: [{ type: "message", sections: [{ type: "text", text: "x", annotations: [{ url: "not a url", title: "t" }] }] }] });
    expect(r.citations[0]).toMatchObject({ url: "not a url", domain: "" });
  });
});

describe("createAiCapture routes each platform to a path that can serve it", () => {
  const api = () => ({ llmResponse: vi.fn().mockResolvedValue({ data: RESULT, costUsd: 0.03 }) });
  const cdp = () => ({ run: vi.fn().mockResolvedValue({ textContent: "from browser", rawOutput: {}, webQueries: [], citations: [] }) });

  it("sends ChatGPT, Claude and Perplexity to DataForSEO with the right endpoint and model, and returns the cost", async () => {
    const dfs = api();
    const capture = createAiCapture({ dataforseo: dfs });
    const res = await capture.run("claude", "a prompt", { webSearch: true });
    expect(dfs.llmResponse).toHaveBeenCalledWith("claude", "a prompt", { model: DATAFORSEO_ROUTES.claude!.model, webSearch: true });
    expect(res.costUsd).toBe(0.03);
    expect(res.citations).toHaveLength(2);
    await capture.run("chatgpt", "p");
    expect(dfs.llmResponse).toHaveBeenLastCalledWith("chat_gpt", "p", { model: "gpt-5-mini", webSearch: true });
    await capture.run("perplexity", "p");
    expect(dfs.llmResponse).toHaveBeenLastCalledWith("perplexity", "p", expect.objectContaining({ model: "sonar" }));
  });

  it("sends Google AI Mode, Copilot and Grok to the browser capture", async () => {
    const browser = cdp();
    const capture = createAiCapture({ dataforseo: api(), cdp: browser });
    await capture.run("grok", "p", { webSearch: true });
    expect(browser.run).toHaveBeenCalledWith("grok", "p", { webSearch: true });
  });

  it("falls back to the browser for an API platform when DataForSEO is not configured", async () => {
    const browser = cdp();
    const res = await createAiCapture({ cdp: browser }).run("chatgpt", "p");
    expect(res.textContent).toBe("from browser");
  });

  it("says plainly, and fails, when no path can serve the platform", async () => {
    const capture = createAiCapture({ dataforseo: api() });
    await expect(capture.run("copilot", "p")).rejects.toThrow(/copilot: no capture path available/);
  });

  it("reports which platforms it can serve", () => {
    const onlyApi = createAiCapture({ dataforseo: api() });
    expect(["chatgpt", "claude", "perplexity", "google-ai-mode", "copilot", "grok"].map((p) => onlyApi.supports(p))).toEqual([true, true, true, false, false, false]);
    expect(createAiCapture({ dataforseo: api(), cdp: cdp() }).supports("grok")).toBe(true);
    expect(createAiCapture({}).supports("chatgpt")).toBe(false);
  });
});

describe("DataforseoClient.llmResponse", () => {
  const limiter = { acquire: vi.fn().mockResolvedValue(undefined) } as unknown as RateLimiter;
  const ok = (json: unknown) => vi.fn().mockResolvedValue({ ok: true, json: async () => json, text: async () => "" });

  it("posts the documented body to the live endpoint and returns tasks[0].result[0] with the task cost", async () => {
    const fetchFn = ok({ tasks: [{ status_code: 20000, cost: 0.029631, result: [RESULT] }] });
    const client = createDataforseoClient("l", "p", limiter, fetchFn as any, "https://sandbox.dataforseo.com/v3");
    const out = await client.llmResponse("chat_gpt", "why?", { model: "gpt-5-mini", webSearch: true, countryIsoCode: "IN" });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://sandbox.dataforseo.com/v3/ai_optimization/chat_gpt/llm_responses/live");
    expect(JSON.parse(init.body)).toEqual([{ user_prompt: "why?", model_name: "gpt-5-mini", web_search: true, web_search_country_iso_code: "IN" }]);
    expect(out).toEqual({ data: RESULT, costUsd: 0.029631 });
    expect(client.sandbox).toBe(true);
  });

  it("treats a failed TASK inside an HTTP 200 as an error, not an empty answer", async () => {
    const fetchFn = ok({ tasks: [{ status_code: 40501, status_message: "Invalid Field: 'model_name'." }] });
    const client = createDataforseoClient("l", "p", limiter, fetchFn as any);
    await expect(client.llmResponse("claude", "p", { model: "nope" })).rejects.toThrow(/task failed \(40501\).*model_name/);
  });

  it("refuses a prompt over 500 characters without making a billed call", async () => {
    const fetchFn = ok({});
    const client = createDataforseoClient("l", "p", limiter, fetchFn as any);
    await expect(client.llmResponse("claude", "x".repeat(501), { model: "m" })).rejects.toThrow(/limit is 500/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("is not marked sandbox on the live base URL", () => {
    expect(createDataforseoClient("l", "p", limiter, ok({}) as any).sandbox).toBe(false);
  });
});
