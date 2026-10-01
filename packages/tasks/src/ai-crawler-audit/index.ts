import type { StepContext, TaskModule } from "../types.js";

export interface AiCrawlerAuditInput {
  siteUrl: string;
  runId: string;
}

export interface RobotsCheckResult {
  blockedBots: string[];
  robotsFound: boolean;
  rawRobotsTxt: string | null;
}

export interface HtmlCheckResult {
  isEmptyCsrShell: boolean;
  htmlLength: number;
}

export const TARGET_BOTS = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"];

/**
 * Helper to check if any of TARGET_BOTS are blocked in robots.txt content for root access.
 */
export function checkBlockedBots(robotsTxt: string): string[] {
  const lines = robotsTxt.split("\n");
  const blockedAgents = new Set<string>();

  interface Block {
    userAgents: string[];
    disallows: string[];
    allows: string[];
  }

  const blocks: Block[] = [];
  let currentBlock: Block = { userAgents: [], disallows: [], allows: [] };

  for (let line of lines) {
    line = line.split("#")[0]!.trim();
    if (!line) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;

    const key = line.substring(0, colonIdx).trim().toLowerCase();
    const val = line.substring(colonIdx + 1).trim();

    if (key === "user-agent") {
      // If we previously had disallows or allows, start a new block
      if (currentBlock.disallows.length > 0 || currentBlock.allows.length > 0) {
        if (currentBlock.userAgents.length > 0) {
          blocks.push(currentBlock);
        }
        currentBlock = { userAgents: [val], disallows: [], allows: [] };
      } else {
        currentBlock.userAgents.push(val);
      }
    } else if (key === "disallow") {
      if (val) {
        currentBlock.disallows.push(val);
      }
    } else if (key === "allow") {
      if (val) {
        currentBlock.allows.push(val);
      }
    }
  }

  if (currentBlock.userAgents.length > 0) {
    blocks.push(currentBlock);
  }

  for (const bot of TARGET_BOTS) {
    const botLower = bot.toLowerCase();

    // Find the most specific matching block for this bot (specific agent over wildcard *)
    let matchingBlock = blocks.find((b) =>
      b.userAgents.some((ua) => ua.toLowerCase() === botLower)
    );

    if (!matchingBlock) {
      matchingBlock = blocks.find((b) =>
        b.userAgents.some((ua) => ua === "*")
      );
    }

    if (matchingBlock) {
      // Check if root '/' or '/*' is disallowed
      const rootDisallowed = matchingBlock.disallows.some(
        (path) => path === "/" || path === "/*"
      );
      // Check if root '/' is explicitly allowed
      const rootAllowed = matchingBlock.allows.some(
        (path) => path === "/" || path === "/*"
      );

      if (rootDisallowed && !rootAllowed) {
        blockedAgents.add(bot);
      }
    }
  }

  return Array.from(blockedAgents);
}

/**
 * Helper to check if HTML content is an empty CSR shell.
 * E.g. `<div id="root"></div>` or `<div id="app"></div>` with no server-rendered content text/nodes.
 */
export function isCsrShell(html: string): boolean {
  // Strip script, style, and HTML comments to evaluate rendered visible/content structure
  const cleanHtml = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  // Look for common CSR mounting points like <div id="root"></div> or <div id="app"></div> or <main id="root"></main>
  const csrContainerRegex = /<(?:div|main|section)\s+[^>]*id=["'](?:root|app|__next|app-root)["'][^>]*>\s*<\/(?:div|main|section)>/i;

  if (csrContainerRegex.test(cleanHtml)) {
    // Extract body text content roughly
    const bodyMatch = cleanHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    const bodyContent = bodyMatch ? bodyMatch[1] : cleanHtml;
    // Remove all remaining HTML tags
    const textOnly = bodyContent.replace(/<[^>]+>/g, "").trim();

    // If there is no meaningful body text content (< 20 chars), it's an empty CSR shell
    if (textOnly.length < 20) {
      return true;
    }
  }

  return false;
}

export const aiCrawlerAuditTask: TaskModule = {
  taskId: "ai-crawler-audit",
  steps: [
    {
      name: "audit-robots-and-html",
      run: async (ctx: StepContext, input: AiCrawlerAuditInput) => {
        const siteUrl = input.siteUrl.endsWith("/") ? input.siteUrl : `${input.siteUrl}/`;
        const robotsUrl = `${siteUrl}robots.txt`;

        let blockedBots: string[] = [];
        let isCsr = false;
        // A failed fetch and a successful fetch that found nothing wrong
        // must NOT look the same downstream - both currently default
        // blockedBots/isCsr to their "all clear" values, so track fetch
        // success separately and surface a failure as its own finding.
        let robotsFetchFailed = false;
        let htmlFetchFailed = false;

        // 1. Fetch robots.txt. A non-ok response (404 in particular) is NOT
        // a failure - a missing robots.txt is normal and means no crawl
        // restrictions, same as today. Only a thrown exception (network
        // failure, invalid protocol, DNS error) counts as "couldn't check."
        try {
          const robotsRes = await fetch(robotsUrl);
          if (robotsRes.ok) {
            const robotsTxt = await robotsRes.text();
            blockedBots = checkBlockedBots(robotsTxt);
          }
        } catch (err: unknown) {
          robotsFetchFailed = true;
          ctx.logger.warn("ai-crawler-audit: failed to fetch robots.txt", {
            robotsUrl,
            error: String(err),
          });
        }

        // 2. Fetch homepage HTML directly (plain fetch)
        try {
          const htmlRes = await fetch(siteUrl);
          if (htmlRes.ok) {
            const html = await htmlRes.text();
            isCsr = isCsrShell(html);
          }
        } catch (err: unknown) {
          htmlFetchFailed = true;
          ctx.logger.warn("ai-crawler-audit: failed to fetch homepage HTML", {
            siteUrl,
            error: String(err),
          });
        }

        return {
          siteUrl,
          runId: input.runId,
          blockedBots,
          isCsr,
          robotsFetchFailed,
          htmlFetchFailed,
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
          blockedBots: string[];
          isCsr: boolean;
          robotsFetchFailed?: boolean;
          htmlFetchFailed?: boolean;
        }
      ) => {
        const findingsToInsert = [];

        // A failed fetch is its own finding - it must never look identical
        // to "fetched fine, nothing wrong" (blockedBots=[]/isCsr=false),
        // which is what silently happened before this fix.
        if (input.robotsFetchFailed || input.htmlFetchFailed) {
          const failedChecks = [
            input.robotsFetchFailed && "robots.txt",
            input.htmlFetchFailed && "homepage HTML",
          ].filter(Boolean);
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "ai-crawler-audit",
            run_id: input.runId,
            finding_type: "fetch_failed",
            severity: "error",
            entity_url: input.siteUrl,
            detail: { message: `Could not fetch ${failedChecks.join(" and ")} - audit incomplete for this run` },
          });
        }

        // Severity: 'error' per requirement
        if (input.blockedBots.length > 0) {
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "ai-crawler-audit",
            run_id: input.runId,
            finding_type: "crawler_access_blocked",
            severity: "error",
            entity_url: `${input.siteUrl}robots.txt`,
            detail: { blockedBots: input.blockedBots },
          });
        }

        if (input.isCsr) {
          findingsToInsert.push({
            tenant_id: ctx.tenantId,
            task_id: "ai-crawler-audit",
            run_id: input.runId,
            finding_type: "empty_csr_shell",
            severity: "error",
            entity_url: input.siteUrl,
            detail: { message: "Homepage appears to be an empty client-side rendered shell" },
          });
        }

        let touchedIds: string[] = [];
        const seenFindingTypes = new Set<string>();

        // Note: The possible finding types from this module are:
        // "fetch_failed", "crawler_access_blocked", "empty_csr_shell"
        const allPossibleFindingTypes = ["fetch_failed", "crawler_access_blocked", "empty_csr_shell"];

        for (const f of findingsToInsert) {
          seenFindingTypes.add(f.finding_type);
          const detailStr = JSON.stringify(f.detail);

          const existing = await ctx.db
            .selectFrom("findings")
            .select("id")
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-crawler-audit")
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

        // Resolve untouched open findings for ALL types this module can produce
        for (const type of allPossibleFindingTypes) {
          let resolveQuery = ctx.db
            .updateTable("findings")
            .set({ resolved_at: new Date() })
            .where("tenant_id", "=", ctx.tenantId)
            .where("task_id", "=", "ai-crawler-audit")
            .where("finding_type", "=", type)
            .where("resolved_at", "is", null);

          if (touchedIds.length > 0) {
            resolveQuery = resolveQuery.where("id", "not in", touchedIds);
          }
          await resolveQuery.execute();
        }

        ctx.logger.info("ai-crawler-audit: recorded findings", {
          count: findingsToInsert.length,
          siteUrl: input.siteUrl,
        });

        return { findingsCount: findingsToInsert.length };
      },
    },
  ],
};
