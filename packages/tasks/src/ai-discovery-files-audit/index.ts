import type { StepContext, TaskModule } from "../types.js";
import { fetchWithSsrfValidation, RateLimiter } from "@3eo/integrations";

export interface AiDiscoveryFilesAuditInput {
  baseUrl: string;
  runId: string;
}

export const AI_DISCOVERY_FILES = [
  "/llms.txt",
  "/llms-full.txt",
  "/llms.html",
  "/identity.json",
  "/ai-agents.json",
  "/AGENTS.md",
  "/brand.txt",
  "/faq-ai.txt",
  "/pricing.md",
  "/services.md",
  "/.well-known/ai.txt",
  "/.well-known/ai.json",
  "/.well-known/security.txt",
  "/ai/summary.json",
  "/ai/faq.json",
  "/ai/service.json",
];

export type CheckStatus = "present" | "missing" | "malformed_json" | "fetch_failed" | "empty_or_implausible";

export interface FileCheckResult {
  path: string;
  url: string;
  status: CheckStatus;
}

export const aiDiscoveryFilesAuditTask: TaskModule = {
  taskId: "ai-discovery-files-audit",
  steps: [
    {
      name: "fetch",
      run: async (ctx: StepContext, input: AiDiscoveryFilesAuditInput) => {
        const baseUrl = input.baseUrl.endsWith("/") ? input.baseUrl.slice(0, -1) : input.baseUrl;
        const results: FileCheckResult[] = [];

        const limiter = new RateLimiter(1, 1);
        const expectedOrigin = new URL(baseUrl).origin;

        for (const path of AI_DISCOVERY_FILES) {
          const url = `${baseUrl}${path}`;
          try {
            const { response: res } = await fetchWithSsrfValidation(
              url,
              expectedOrigin,
              "3eoBot/1.0 (+https://3eo.app)",
              limiter,
              globalThis.fetch
            );

            if (!res || !res.ok) {
              results.push({ path, url, status: "missing" });
            } else {
              if (path.endsWith(".json")) {
                const text = await res.text();
                try {
                  JSON.parse(text);
                  results.push({ path, url, status: "present" });
                } catch (e) {
                  results.push({ path, url, status: "malformed_json" });
                }
              } else if (path === "/llms.txt" || path === "/llms-full.txt") {
                const contentType = res.headers.get("content-type") || "";
                const text = await res.text();
                if (contentType.includes("text/html") || text.trim().length < 50) {
                  results.push({ path, url, status: "empty_or_implausible" });
                } else {
                  results.push({ path, url, status: "present" });
                }
              } else {
                results.push({ path, url, status: "present" });
              }
            }
          } catch (err: unknown) {
            ctx.logger.warn("ai-discovery-files-audit: failed to fetch file", {
              url,
              error: String(err),
            });
            results.push({ path, url, status: "fetch_failed" });
          }
        }

        return {
          baseUrl,
          runId: input.runId,
          results,
        };
      },
    },
    {
      name: "write",
      run: async (
        ctx: StepContext,
        input: {
          baseUrl: string;
          runId: string;
          results: FileCheckResult[];
        }
      ) => {
        const findingsToInsert = [];
        let hasFetchFailed = false;

        for (const result of input.results) {
          if (result.status === "missing") {
            const isLlmsTxt = result.path === "/llms.txt" || result.path === "/llms-full.txt";
            findingsToInsert.push({
              tenant_id: ctx.tenantId,
              task_id: "ai-discovery-files-audit",
              run_id: input.runId,
              finding_type: "ai_discovery_file_missing",
              severity: isLlmsTxt ? "medium" : "warning",
              entity_url: result.url,
              detail: { message: `AI discovery file is missing: ${result.path}` },
            });
          } else if (result.status === "empty_or_implausible") {
            findingsToInsert.push({
              tenant_id: ctx.tenantId,
              task_id: "ai-discovery-files-audit",
              run_id: input.runId,
              finding_type: "ai_discovery_file_implausible",
              severity: "medium",
              entity_url: result.url,
              detail: { message: `AI discovery file is present but appears empty or implausible: ${result.path}` },
            });
          } else if (result.status === "malformed_json") {
            findingsToInsert.push({
              tenant_id: ctx.tenantId,
              task_id: "ai-discovery-files-audit",
              run_id: input.runId,
              finding_type: "ai_discovery_file_malformed",
              severity: "error",
              entity_url: result.url,
              detail: { message: `AI discovery JSON file is malformed: ${result.path}` },
            });
          } else if (result.status === "fetch_failed") {
            hasFetchFailed = true;
          }
        }

        if (hasFetchFailed) {
          const failedPaths = input.results.filter(r => r.status === "fetch_failed").map(r => r.path);
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "ai-discovery-files-audit",
            run_id: input.runId,
            finding_type: "fetch_failed",
            severity: "error",
            entity_url: input.baseUrl,
            detail: { message: `Could not fetch some AI discovery files - audit incomplete for this run (${failedPaths.join(", ")})` },
          });
        }

        let touchedIds: string[] = [];
        const allPossibleFindingTypes = [
          "ai_discovery_file_missing",
          "ai_discovery_file_implausible",
          "ai_discovery_file_malformed",
          "fetch_failed"
        ];

        for (const f of findingsToInsert) {
          const detailStr = JSON.stringify(f.detail);
          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-discovery-files-audit")
            .where("finding_type", "=", f.finding_type)
            .where("entity_url", "=", f.entity_url)
            .where("resolved_at", "is", null)
            .executeTakeFirst();

          if (existing) {
            await ctx.db
              .updateTable("findings")
              .set({
                last_seen_at: new Date(),
                detail: detailStr,
                run_id: f.run_id,
                severity: f.severity,
              })
              .where("id", "=", existing.id)
              .execute();
            touchedIds.push(existing.id);
          } else {
            const inserted = await ctx.db
              .insertInto("findings")
              .values({
                ...f,
                detail: detailStr,
                first_seen_at: new Date(),
                last_seen_at: new Date(),
              })
              .returning("id")
              .executeTakeFirst();
            if (inserted) {
              touchedIds.push(inserted.id);
            }
          }
        }

        for (const type of allPossibleFindingTypes) {
          let resolveQuery = ctx.db
            .updateTable("findings")
            .set({ resolved_at: new Date() })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-discovery-files-audit")
            .where("finding_type", "=", type)
            .where("resolved_at", "is", null);

          if (touchedIds.length > 0) {
            resolveQuery = resolveQuery.where("id", "not in", touchedIds);
          }
          await resolveQuery.execute();
        }

        ctx.logger.info("ai-discovery-files-audit: recorded findings", {
          count: findingsToInsert.length,
          baseUrl: input.baseUrl,
        });

        return { findingsCount: findingsToInsert.length };
      },
    },
  ],
};
