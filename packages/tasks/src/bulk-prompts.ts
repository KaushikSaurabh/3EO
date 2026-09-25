const MAX_PROMPTS = 100;

export interface SkippedLines {
  blank: number;
  duplicateOfExisting: string[];
  duplicateInPaste: string[];
  overCapacity: string[];
}

export interface BulkPromptParse {
  added: string[];
  skipped: SkippedLines;
}

export interface ParseBulkPromptsOptions {
  existing?: readonly string[];
  limit?: number;
}

function dedupeKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function parseBulkPrompts(text: string, options: ParseBulkPromptsOptions = {}): BulkPromptParse {
  const { existing = [], limit = MAX_PROMPTS } = options;

  const seen = new Set(existing.map(dedupeKey));
  const room = Math.max(0, limit - existing.length);

  const added: string[] = [];
  const skipped: SkippedLines = {
    blank: 0,
    duplicateOfExisting: [],
    duplicateInPaste: [],
    overCapacity: [],
  };

  const withinPaste = new Set<string>();

  for (const raw of text.split(/\r?\n/)) {
    const value = raw.trim();
    if (value.length === 0) {
      skipped.blank += 1;
      continue;
    }

    const key = dedupeKey(value);
    if (withinPaste.has(key)) {
      skipped.duplicateInPaste.push(value);
      continue;
    }
    if (seen.has(key)) {
      skipped.duplicateOfExisting.push(value);
      continue;
    }

    if (added.length >= room) {
      skipped.overCapacity.push(value);
      continue;
    }

    withinPaste.add(key);
    added.push(value);
  }

  return { added, skipped };
}

export function describeSkipped(skipped: SkippedLines): string | null {
  const parts: string[] = [];
  const duplicates = skipped.duplicateOfExisting.length + skipped.duplicateInPaste.length;
  if (duplicates > 0) {
    parts.push(`${duplicates} duplicate${duplicates === 1 ? "" : "s"}`);
  }
  if (skipped.blank > 0) {
    parts.push(`${skipped.blank} blank line${skipped.blank === 1 ? "" : "s"}`);
  }
  if (parts.length === 0) return null;
  return `Skipped ${parts.join(" and ")}.`;
}
