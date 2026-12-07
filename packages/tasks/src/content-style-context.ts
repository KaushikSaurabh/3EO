import type { StepContext } from "./types.js";

// Standing house-style rules, given to the model BEFORE it drafts so it does not have to learn them
// from a failed lint. These mirror scripts/ai_tell_lint.py (which enforces them) and
// CONTENT_STANDARDS.md. Keep the three in step: change a rule in all of them.
export const HOUSE_STYLE_RULES = [
  "House style (hard rules; a draft that breaks them is rejected):",
  "- Never use an em dash or an en dash between words. Write a spaced hyphen ( - ). Numeric ranges: 2-3 days.",
  "- Never use these words: delve, tapestry, testament to, underscore, pivotal, boasts, nestled, vibrant, foster, showcasing, highlighting, leverage, crucial, seamless, robust, game-changer, realm, navigating, landscape, multifaceted, nuanced, intricate, elevate, embark, unlock, harness, bustling, meticulous.",
  "- Do not start a sentence with Moreover, Furthermore or Additionally.",
  "- No \"not just X, but Y\" or \"not A, it's B\". State the claim directly. At most one per piece.",
  "- No chat phrases such as \"Let's dive in\". No \"experts argue\" or \"many believe\" with no source to show.",
  "- Say \"is\", not \"serves as\" or \"stands as\". Use plain verbs and concrete words. Cut words that do no work.",
  "- Use a figure, date or source only if it is given in the material you were supplied. Never invent one: if you lack it, keep the sentence general or write [SOURCE NEEDED: what to look up].",
].join("\n");

export async function buildStyleContext(
  db: StepContext["db"],
  tenantId: string,
  kind: string
): Promise<string> {
  return `${HOUSE_STYLE_RULES}\n\n${await buildHistoryContext(db, tenantId, kind)}`;
}

async function buildHistoryContext(
  db: StepContext["db"],
  tenantId: string,
  kind: string
): Promise<string> {
  const approvedRows = await db
    .selectFrom("artifacts")
    .where("tenant_id", "=", tenantId)
    .where("kind", "=", kind)
    .where("status", "=", "approved")
    .select(["content"])
    .orderBy("generated_at", "desc")
    .limit(2)
    .execute();

  const failedRows = await db
    .selectFrom("artifacts")
    .where("tenant_id", "=", tenantId)
    .where("kind", "=", kind)
    .where("status", "=", "lint_failed")
    .where("lint_output", "is not", null)
    .select(["lint_output"])
    .orderBy("generated_at", "desc")
    .limit(3)
    .execute();

  if (approvedRows.length === 0 && failedRows.length === 0) {
    return "";
  }

  let result = "";

  if (approvedRows.length > 0) {
    result += "Approved examples - match this style:\n";
    for (const row of approvedRows) {
      if (!row.content) continue;
      // Cap at ~800 chars
      const content = row.content.length > 800 ? row.content.slice(0, 800) + "..." : row.content;
      result += `---\n${content}\n---\n`;
    }
    result += "\n";
  }

  if (failedRows.length > 0) {
    const mistakes = new Set<string>();
    for (const row of failedRows) {
      if (!row.lint_output) continue;
      const lines = row.lint_output.split("\n");
      for (const line of lines) {
        if (line.trim().startsWith("[!]")) {
          mistakes.add(line.trim().slice(4).trim());
        }
      }
    }

    if (mistakes.size > 0) {
      result += "Past mistakes - do not repeat these:\n";
      for (const mistake of mistakes) {
        result += `- ${mistake}\n`;
      }
      result += "\n";
    }
  }

  return result;
}
