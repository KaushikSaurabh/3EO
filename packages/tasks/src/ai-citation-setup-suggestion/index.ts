import type { StepContext, TaskModule } from "../types.js";
import { getWebsiteExcerpt } from "@3eo/integrations";

export interface AiCitationSetupSuggestionInput {
  baseUrl: string;
  brandName?: string;
  runId: string;
}

function cleanDomain(urlOrDomain: string): string {
  try {
    const url = new URL(urlOrDomain.startsWith("http") ? urlOrDomain : `https://${urlOrDomain}`);
    return url.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return urlOrDomain.replace(/^www\./, "").toLowerCase();
  }
}

function isSubPage(analysisUrl: string): boolean {
  try {
    const url = new URL(analysisUrl);
    return url.pathname !== "/" || url.search !== "" || url.hash !== "";
  } catch {
    return false;
  }
}

function filterRedundantAliases(aliases: string[], canonicalName: string): string[] {
  const canonical = canonicalName.trim().toLowerCase();
  if (!canonical) return aliases;
  return aliases.filter((a) => !a.toLowerCase().includes(canonical));
}

function uniqueLowercase(arr: string[]): string[] {
  return Array.from(new Set(arr.map(s => s.trim().toLowerCase()).filter(Boolean)));
}

function toKebabCase(tag: string): string {
  return tag
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const aiCitationSetupSuggestionTask: TaskModule = {
  taskId: "ai-citation-setup-suggestion",
  steps: [
    {
      name: "analyze",
      run: async (ctx: StepContext, input: AiCitationSetupSuggestionInput) => {
        const { baseUrl, brandName, runId } = input;

        if (!ctx.clients.llm) {
          throw new Error("ai-citation-setup-suggestion: llm client is not configured on ctx.clients.llm");
        }

        const trackedDomain = cleanDomain(baseUrl);
        const excerpt = await getWebsiteExcerpt(baseUrl);

        const brandNameHint = brandName || trackedDomain;
        const brandNameWasProvided = !!brandName;

        const excerptBlock = excerpt
          ? `\nText from ${baseUrl}:\n---\n${excerpt}\n---\n`
          : "\n";

        const nameLine = brandNameWasProvided
          ? `Brand name (given by the user — keep it; correct only formatting): ${brandNameHint}`
          : `Likely brand name (from domain): ${brandNameHint}`;

        const scopeNote = isSubPage(baseUrl)
          ? `\nThis is one page on ${trackedDomain}, not the site root. If it covers a sub-brand, product line, or regional arm, scope the brand name, competitors, and prompts to THAT rather than to the parent company.\n`
          : "";

        const prompt = `Analyze the brand at ${baseUrl}.

${nameLine}
${scopeNote}${excerptBlock}
Use web search to verify facts. Never invent information — return empty arrays when uncertain.

You MUST return the structured JSON object — even if you can find nothing about this brand. In that case set brandName to the likely name above and return empty arrays for every other field. Refusing to produce JSON, or replying with prose explaining what you don't know, is a failure mode; an object with mostly-empty arrays is the correct answer when information is genuinely unavailable.

For "nicheQueries", list high-intent, category-level queries a potential customer in this space might ask an AI engine, independent of the specific brand. The "intent" should be a short label like "informational", "commercial", or "comparison".

Generate a JSON object with the following schema:
{
  "brandName": "string",
  "additionalDomains": ["string"],
  "aliases": ["string"],
  "competitors": [{ "name": "string", "domains": ["string"], "aliases": ["string"] }],
  "suggestedPrompts": [{ "prompt": "string", "tags": ["string"] }],
  "nicheQueries": [{ "query": "string", "intent": "string" }]
}`;

        ctx.logger.info("ai-citation-setup-suggestion: generating suggestions", { baseUrl, runId });
        const draftResult = await ctx.clients.llm.draftWithLintGate(prompt);
        let content = draftResult.content.trim();

        if (content.startsWith("```json")) {
           content = content.replace(/^```json\s*/, '').replace(/\s*```$/, '');
        }

        let raw: any;
        try {
           raw = JSON.parse(content);
        } catch (err) {
           throw new Error(`Failed to parse LLM response as JSON: ${content}`);
        }

        const finalBrandName = brandName ?? ((raw.brandName || brandNameHint).trim() || brandNameHint);

        const ownedDomains = new Set([trackedDomain]);
        const additionalDomains = uniqueLowercase(raw.additionalDomains ?? []).filter(d => d !== trackedDomain);
        for (const d of additionalDomains) ownedDomains.add(d);

        const aliases = filterRedundantAliases(Array.from(new Set((raw.aliases ?? []).map((a: string) => a.trim()).filter(Boolean))), finalBrandName);

        const competitors = [];
        const claimedDomains = new Set<string>();

        for (const competitor of raw.competitors ?? []) {
          if (competitors.length >= 10) break;
          if (typeof competitor?.name !== "string" || !competitor.name.trim()) continue;
          const domains = uniqueLowercase((competitor.domains ?? []).filter((d: string) => !ownedDomains.has(d)));
          if (domains.length === 0 || domains.some((d) => claimedDomains.has(d))) continue;
          for (const d of domains) claimedDomains.add(d);

          const name = competitor.name.trim();
          competitors.push({
             name,
             domains,
             aliases: filterRedundantAliases(Array.from(new Set((competitor.aliases ?? []).map((a: string) => a.trim()).filter(Boolean))), name)
          });
        }

        const suggestedPrompts = [];
        const seenPrompts = new Set<string>();
        for (const suggestion of raw.suggestedPrompts ?? []) {
          if (suggestedPrompts.length >= 30) break;
          if (typeof suggestion?.prompt !== "string") continue;
          const p = suggestion.prompt.trim().toLowerCase();
          if (!p || seenPrompts.has(p)) continue;
          seenPrompts.add(p);
          suggestedPrompts.push({
            prompt: p,
            tags: uniqueLowercase((suggestion.tags ?? []).map(toKebabCase).filter(Boolean)).slice(0, 3)
          });
        }

        const nicheQueries = [];
        const seenNicheQueries = new Set<string>();
        for (const nq of raw.nicheQueries ?? []) {
          if (nicheQueries.length >= 30) break;
          if (typeof nq?.query !== "string") continue;
          const q = nq.query.trim().toLowerCase();
          if (!q || seenNicheQueries.has(q)) continue;

          let intentLabel = "informational";
          if (typeof nq.intent === "string") {
            const trimmedIntent = nq.intent.trim().toLowerCase();
            if (trimmedIntent) {
               intentLabel = trimmedIntent;
            }
          }

          seenNicheQueries.add(q);
          nicheQueries.push({
            query: q,
            intent: intentLabel
          });
        }

        const suggestion = {
          brandName: finalBrandName,
          website: trackedDomain,
          additionalDomains,
          aliases,
          competitors,
          suggestedPrompts,
          nicheQueries
        };

        const findingType = "ai_citation_setup_suggestion";
        const entityUrl = trackedDomain;
        const detailStr = JSON.stringify(suggestion);
        let touchedIds: string[] = [];

        const existing = await ctx.db
          .selectFrom("findings")
          .select("id")
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "ai-citation-setup-suggestion")
          .where("finding_type", "=", findingType)
          .where("entity_url", "=", entityUrl)
          .where("resolved_at", "is", null)
          .executeTakeFirst();

        if (existing) {
          await ctx.db
            .updateTable("findings")
            .set({
              last_seen_at: new Date(),
              detail: detailStr,
              run_id: runId,
              severity: "info",
            })
            .where("id", "=", existing.id)
            .execute();
          touchedIds.push(existing.id);
        } else {
          const inserted = await ctx.db
            .insertInto("findings")
            .values({
              tenant_id: ctx.tenantId,
              task_id: "ai-citation-setup-suggestion",
              run_id: runId,
              finding_type: findingType,
              severity: "info",
              entity_url: entityUrl,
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

        // Resolve untouched open findings for this type
        let resolveQuery = ctx.db
          .updateTable("findings")
          .set({ resolved_at: new Date() })
          .where("tenant_id", "=", ctx.tenantId)
          .where("task_id", "=", "ai-citation-setup-suggestion")
          .where("finding_type", "=", findingType)
          .where("resolved_at", "is", null);

        if (touchedIds.length > 0) {
          resolveQuery = resolveQuery.where("id", "not in", touchedIds);
        }
        await resolveQuery.execute();

        ctx.logger.info("ai-citation-setup-suggestion: saved suggestion", { baseUrl, runId });

        return { suggestion };
      }
    }
  ]
};
