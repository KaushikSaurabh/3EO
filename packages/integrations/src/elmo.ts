import type { BrandAnalytics } from "@3eo/tasks";

export interface ElmoErrorResponse {
  error: string;
  message?: string;
  code?: string;
}

export class ElmoApiError extends Error {
  public status: number;
  public body: ElmoErrorResponse | null;
  public code?: string;

  constructor(status: number, message: string, body: ElmoErrorResponse | null) {
    super(message);
    this.name = "ElmoApiError";
    this.status = status;
    this.body = body;
    this.code = body?.code;
  }
}

export function createElmoClient(
  credentials: { apiKey: string; baseUrl: string },
  fetchFn: typeof fetch = globalThis.fetch
) {
  return {
    async getBrandAnalytics(
      brandId: string,
      options?: { windowDays?: number }
    ): Promise<BrandAnalytics> {
      const url = new URL(`${credentials.baseUrl}/brands/${brandId}/analytics`);

      // "Query params this endpoint accepts (a window-start param, a window-end param... 
      // for this PR just use a trailing 30-day default window, no per-tenant window configuration yet."
      const windowDays = options?.windowDays ?? 30;
      const end = new Date();
      const start = new Date(end.getTime() - windowDays * 24 * 60 * 60 * 1000);
      
      url.searchParams.set("start", start.toISOString());
      url.searchParams.set("end", end.toISOString());

      const response = await fetchFn(url.toString(), {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${credentials.apiKey}`,
          "Accept": "application/json"
        }
      });

      if (!response.ok) {
        let errorBody: ElmoErrorResponse | null = null;
        let message = `Elmo API failed (${response.status})`;
        try {
          const rawText = await response.text();
          if (rawText) {
            errorBody = JSON.parse(rawText);
            if (errorBody?.message) {
              message = `Elmo API failed (${response.status}): ${errorBody.message}`;
            } else if (errorBody?.error) {
              message = `Elmo API failed (${response.status}): ${errorBody.error}`;
            }
          }
        } catch {
          // ignore parsing errors and use fallback
        }
        throw new ElmoApiError(response.status, message, errorBody);
      }

      return response.json() as Promise<BrandAnalytics>;
    }
  };
}
