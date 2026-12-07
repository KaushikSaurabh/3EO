import { RateLimiter } from "./rate-limiter.js";
import type { DataforseoClient, SerpResult, BacklinksSummary, KeywordVolume, BacklinkGapItem } from "@3eo/tasks";

export function createDataforseoClient(
  login: string,
  password: string,
  limiter: RateLimiter = new RateLimiter(1, 1),
  fetchFn: typeof fetch = globalThis.fetch,
  // ponytail: sandbox hook — DataForSEO's sandbox.dataforseo.com mirrors
  // every endpoint used here 1:1 (same creds, same response shape, dummy
  // data, free/unbilled) - point baseUrl there for a real integration test
  // instead of a mocked fetch. Upgrade to an env-driven default in
  // clients.ts if/when that wiring lands.
  baseUrl: string = "https://api.dataforseo.com/v3"
): DataforseoClient {
  const authHeader = `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`;

  async function makeRequest<T>(method: "GET" | "POST", endpoint: string, body?: unknown): Promise<{ data: T, costUsd: number }> {
    await limiter.acquire();
    const res = await fetchFn(`${baseUrl}${endpoint}`, {
      method,
      headers: {
        "Authorization": authHeader,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`DataForSEO API failed at ${endpoint} (${res.status}): ${errText}`);
    }

    const json = await res.json();
    return { data: json, costUsd: json.tasks?.[0]?.cost || 0 };
  }

  return {
    sandbox: baseUrl.includes("sandbox"),
    async llmResponse(path, prompt, options) {
      // DataForSEO caps user_prompt at 500 characters; refuse here rather than pay for a rejected call.
      if (prompt.length > 500) throw new Error(`DataForSEO LLM prompt is ${prompt.length} characters; the limit is 500`);
      const body: Record<string, unknown> = { user_prompt: prompt, model_name: options.model, web_search: options.webSearch ?? true };
      if (options.countryIsoCode) body.web_search_country_iso_code = options.countryIsoCode;
      const endpoint = `/ai_optimization/${path}/llm_responses/live`;
      const { data: json, costUsd } = await makeRequest<any>("POST", endpoint, [body]);
      const task = json?.tasks?.[0];
      // A 200 HTTP response can still carry a failed task (bad model name, rate limit): that is an error, not an empty answer.
      if (!task || task.status_code !== 20000) {
        throw new Error(`DataForSEO ${endpoint} task failed (${task?.status_code ?? "no task"}): ${task?.status_message ?? "no task returned"}`);
      }
      return { data: task.result?.[0] ?? {}, costUsd };
    },
    async postSerpTask(keyword: string, locationCode: number, languageCode: string) {
      const result = await makeRequest<any>("POST", "/serp/google/organic/task_post", [{ keyword, location_code: locationCode, language_code: languageCode }]);
      return {
        data: result.data.tasks[0].id,
        costUsd: result.costUsd
      };
    },
    // Caller polls isSerpTaskReady on its own schedule. No waiting/polling here.
    async isSerpTaskReady(taskId: string) {
      const result = await makeRequest<any>("GET", "/serp/google/tasks_ready");
      let isReady = false;
      if (result.data.tasks) {
        for (const task of result.data.tasks) {
          if (task.result) {
            for (const res of task.result) {
              if (res.id === taskId) {
                isReady = true;
                break;
              }
            }
          }
        }
      }
      return {
        data: isReady,
        costUsd: result.costUsd
      };
    },
    // Caller fetches results on its own schedule. No waiting/polling here.
    async getSerpResult(taskId: string) {
      const result = await makeRequest<any>("GET", `/serp/google/organic/task_get/advanced/${taskId}`);
      const items = result.data.tasks[0].result[0].items || [];
      const data: SerpResult[] = items
        .filter((item: any) => item.type === "organic")
        .map((item: any) => ({
          rankGroup: item.rank_group,
          rankAbsolute: item.rank_absolute,
          domain: item.domain,
          title: item.title,
          url: item.url,
          description: item.description,
        }));
      return { data, costUsd: result.costUsd };
    },
    async fetchBacklinksSummary(target: string) {
      const result = await makeRequest<any>("POST", "/backlinks/summary/live", [{ target }]);
      const resData = result.data.tasks[0].result[0] || {};
      const data: BacklinksSummary = {
        rank: resData.rank,
        backlinks: resData.backlinks,
        backlinksSpamScore: resData.backlinks_spam_score,
        referringDomains: resData.referring_domains,
      };
      return { data, costUsd: result.costUsd };
    },
    async fetchBulkSpamScores(targets: string[]) {
      const result = await makeRequest<any>("POST", "/backlinks/bulk_spam_score/live", [{ targets }]);
      const items = result.data.tasks[0].result[0].items || [];
      const data: Record<string, number> = {};
      for (const item of items) {
        data[item.target] = item.spam_score;
      }
      return { data, costUsd: result.costUsd };
    },
    async fetchBacklinksList(target: string, limit?: number) {
      const result = await makeRequest<any>("POST", "/backlinks/backlinks/live", [{
        target,
        limit: limit ?? 100,
        backlinks_status_type: "live",
        mode: "as_is"
      }]);
      const items = result.data.tasks?.[0]?.result?.[0]?.items || [];
      const data = items.map((item: any) => ({
        urlFrom: item.url_from,
        urlTo: item.url_to,
        anchor: item.anchor ?? null,
        dofollow: item.dofollow ?? false,
        firstSeen: item.first_seen ?? null,
        lastSeen: item.last_seen ?? null,
        domainFromRank: item.domain_from_rank ?? null,
        backlinkSpamScore: item.backlink_spam_score ?? null,
        isNew: item.is_new ?? false,
        isLost: item.is_lost ?? false
      }));
      return { data, costUsd: result.costUsd };
    },
    async fetchBacklinkGap(targets: string[], excludeTargets: string[], limit?: number) {
      const targetsMap: Record<string, string> = {};
      targets.slice(0, 20).forEach((target, index) => {
        targetsMap[String(index + 1)] = target;
      });

      const result = await makeRequest<any>("POST", "/backlinks/domain_intersection/live", [{
        targets: targetsMap,
        exclude_targets: excludeTargets.slice(0, 10),
        limit: limit ?? 100
      }]);

      const items = result.data.tasks?.[0]?.result?.[0]?.items || [];
      const data: BacklinkGapItem[] = items.map((item: any) => {
        const intersection = item.domain_intersection || {};
        const keys = Object.keys(intersection);
        const primaryInfo = keys.length > 0 ? intersection[keys[0]] : null;

        return {
          domain: primaryInfo?.target || item.domain || "",
          rank: primaryInfo?.rank ?? null,
          backlinks: primaryInfo?.backlinks ?? null,
          referringDomains: primaryInfo?.referring_domains ?? null,
          targetIntersection: item.target_intersection || {}
        };
      });
      return { data, costUsd: result.costUsd };
    },
    async fetchKeywordSearchVolume(keywords: string[], locationCode: number, languageCode: string) {
      const result = await makeRequest<any>("POST", "/keywords_data/google_ads/search_volume/live", [{ keywords, location_code: locationCode, language_code: languageCode }]);
      const items = result.data.tasks[0].result || [];
      const data: KeywordVolume[] = items.map((item: any) => ({
        keyword: item.keyword,
        searchVolume: item.search_volume,
        competition: item.competition,
        cpc: item.cpc,
      }));
      return { data, costUsd: result.costUsd };
    }
  };
}
