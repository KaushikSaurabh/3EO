import type { StepContext } from "./types.js";

export async function buildStyleContext(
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
