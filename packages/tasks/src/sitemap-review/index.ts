import { parseSitemapXml } from "./parser.js";
import type { StepContext, TaskModule, GscSitemapInfo } from "../types.js";

export interface SitemapReviewInput {
  /**
   * GSC-format site identifier (e.g. "sc-domain:example.com" for a domain
   * property, or a URL-prefix property URL) - passed to the GSC sitemaps
   * API AS-IS, never trailing-slash-normalized or otherwise modified. A
   * domain property's identifier is not a URL and a trailing slash makes
   * Google's own API reject it ("is not a valid Search Console site URL").
   */
  siteUrl: string;
  /**
   * Real, fetchable base URL (e.g. "https://example.com") - used to
   * construct the actual sitemap.xml URL for both the direct HTTP fetch
   * and as the GSC API's feedpath (which wants the real sitemap URL, not
   * the GSC site identifier).
   */
  baseUrl: string;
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
        // siteUrl (the GSC identifier) is passed through UNMODIFIED - do not
        // trailing-slash-normalize it, that's only correct for a real URL.
        const siteUrl = input.siteUrl;
        const normalizedBaseUrl = input.baseUrl.endsWith("/") ? input.baseUrl : `${input.baseUrl}/`;
        const sitemapUrl = input.sitemapUrl || `${normalizedBaseUrl}sitemap.xml`;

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

        let touchedIds: string[] = [];
        const allPossibleFindingTypes = [
          "sitemap_fetch_error",
          "sitemap_parse_error",
          "sitemap_empty",
          "sitemap_not_submitted",
          "sitemap_gsc_error",
          "sitemap_gsc_warning"
        ];

        for (const f of findingsToInsert) {
          const detailStr = JSON.stringify(f.detail);

          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "sitemap-review")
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
            .where("task_id", "=", "sitemap-review")
            .where("finding_type", "=", type)
            .where("resolved_at", "is", null);

          if (touchedIds.length > 0) {
            resolveQuery = resolveQuery.where("id", "not in", touchedIds);
          }
          await resolveQuery.execute();
        }

        ctx.logger.info("sitemap-review: recorded findings", {
          count: findingsToInsert.length,
          sitemapUrl: input.sitemapUrl,
        });

        return { findingsCount: findingsToInsert.length };
      },
    },
  ],
};
