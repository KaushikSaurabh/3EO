import { parseSitemapXml } from "./parser.js";
import type { StepContext, TaskModule, GscSitemapInfo } from "../types.js";

export interface SitemapReviewInput {
  siteUrl: string;
  runId: string;
  sitemapUrl?: string;
}

export interface SitemapAuditResult {
  sitemapUrl: string;
  fetchOk: boolean;
  parseOk: boolean;
  errorMessage?: string;
  urlCount: number;
  gscStatusChecked: boolean;
  gscSitemapInfo?: GscSitemapInfo | null;
}

export const sitemapReviewTask: TaskModule = {
  taskId: "sitemap-review",
  steps: [
    {
      name: "fetch-and-check-sitemap",
      run: async (ctx: StepContext, input: SitemapReviewInput) => {
        const siteUrl = input.siteUrl.endsWith("/") ? input.siteUrl : `${input.siteUrl}/`;
        const sitemapUrl = input.sitemapUrl || `${siteUrl}sitemap.xml`;

        let fetchOk = false;
        let parseOk = false;
        let errorMessage: string | undefined;
        let urlCount = 0;

        // 1. Fetch sitemap XML
        try {
          const res = await fetch(sitemapUrl);
          if (res.ok) {
            fetchOk = true;
            const xml = await res.text();
            const parseRes = parseSitemapXml(xml);
            parseOk = parseRes.isValid;
            errorMessage = parseRes.error;
            urlCount = parseRes.urls.length;
          } else {
            errorMessage = `HTTP ${res.status} ${res.statusText}`;
          }
        } catch (err: unknown) {
          errorMessage = err instanceof Error ? err.message : String(err);
        }

        // 2. Check GSC Sitemaps API if GSC client available
        let gscStatusChecked = false;
        let gscSitemapInfo: GscSitemapInfo | null = null;

        if (ctx.clients.gsc && ctx.clients.gsc.getSitemap) {
          try {
            gscSitemapInfo = await ctx.clients.gsc.getSitemap(siteUrl, sitemapUrl);
            gscStatusChecked = true;
          } catch (err: unknown) {
            ctx.logger.warn("sitemap-review: failed to query GSC sitemaps API", {
              siteUrl,
              sitemapUrl,
              error: String(err),
            });
          }
        }

        return {
          siteUrl,
          runId: input.runId,
          sitemapUrl,
          fetchOk,
          parseOk,
          errorMessage,
          urlCount,
          gscStatusChecked,
          gscSitemapInfo,
        };
      },
    },
    {
      name: "write-findings",
      run: async (
        ctx: StepContext,
        input: {
          siteUrl: string;
          runId: string;
          sitemapUrl: string;
          fetchOk: boolean;
          parseOk: boolean;
          errorMessage?: string;
          urlCount: number;
          gscStatusChecked: boolean;
          gscSitemapInfo?: GscSitemapInfo | null;
        }
      ) => {
        const findingsToInsert = [];

        // Severity rules per requirements:
        // - Fetch/parse error => 'error'
        // - Zero URLs => 'warning'
        // - GSC not submitted => 'warning'
        // - GSC sitemap error/warning => 'error' / 'warning'

        if (!input.fetchOk) {
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "sitemap-review",
            run_id: input.runId,
            finding_type: "sitemap_fetch_error",
            severity: "error",
            entity_url: input.sitemapUrl,
            detail: { error: input.errorMessage || "Failed to fetch sitemap XML" },
          });
        } else if (!input.parseOk) {
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "sitemap-review",
            run_id: input.runId,
            finding_type: "sitemap_parse_error",
            severity: "error",
            entity_url: input.sitemapUrl,
            detail: { error: input.errorMessage || "Failed to parse sitemap XML" },
          });
        } else if (input.urlCount === 0) {
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "sitemap-review",
            run_id: input.runId,
            finding_type: "sitemap_empty",
            severity: "warning",
            entity_url: input.sitemapUrl,
            detail: { message: "Sitemap XML contains zero URLs" },
          });
        }

        if (input.gscStatusChecked) {
          if (!input.gscSitemapInfo) {
            findingsToInsert.push({
              tenant_id: ctx.tenantId,
              task_id: "sitemap-review",
              run_id: input.runId,
              finding_type: "sitemap_not_submitted",
              severity: "warning",
              entity_url: input.sitemapUrl,
              detail: { message: "Sitemap is not submitted or known to Google Search Console" },
            });
          } else {
            if (input.gscSitemapInfo.errors) {
              findingsToInsert.push({
                tenant_id: ctx.tenantId,
                task_id: "sitemap-review",
                run_id: input.runId,
                finding_type: "sitemap_gsc_error",
                severity: "error",
                entity_url: input.sitemapUrl,
                detail: { errors: input.gscSitemapInfo.errors },
              });
            }
            if (input.gscSitemapInfo.warnings) {
              findingsToInsert.push({
                tenant_id: ctx.tenantId,
                task_id: "sitemap-review",
                run_id: input.runId,
                finding_type: "sitemap_gsc_warning",
                severity: "warning",
                entity_url: input.sitemapUrl,
                detail: { warnings: input.gscSitemapInfo.warnings },
              });
            }
          }
        }

        if (findingsToInsert.length === 0) {
          ctx.logger.info("sitemap-review: all checks passed cleanly", {
            sitemapUrl: input.sitemapUrl,
          });
          return { findingsCount: 0 };
        }

        await ctx.db.insertInto("findings").values(findingsToInsert.map((f) => ({ ...f, detail: JSON.stringify(f.detail) }))).execute();

        ctx.logger.info("sitemap-review: recorded findings", {
          count: findingsToInsert.length,
          sitemapUrl: input.sitemapUrl,
        });

        return { findingsCount: findingsToInsert.length };
      },
    },
  ],
};
