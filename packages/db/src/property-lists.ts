// tenant_properties stores a LIST as one string (property_id). The original format was
// comma-separated, which silently shreds any item that contains a comma: the app's own suggested
// prompts do ("...across the us, uk, canada, and australia"), and so can a brand or competitor name.
//
// New format: one item per line. Reading stays backward compatible: a value with no newline is
// the legacy comma format and is split on commas, exactly as before. So existing rows keep
// working unchanged, and only values written with formatList() gain comma-safety.
export function parseList(value: string): string[] {
  const parts = value.includes("\n") ? value.split(/\r?\n/) : value.split(",");
  return parts.map((item) => item.trim()).filter(Boolean);
}

export function formatList(items: readonly string[]): string {
  const clean = items.map((item) => item.trim()).filter(Boolean);
  for (const item of clean) {
    if (/[\r\n]/.test(item)) throw new Error("list items cannot contain line breaks");
  }
  // A single item that has no newline would be re-read as the legacy comma format and split
  // at its commas, so a lone item with a comma gets a trailing newline to force the new format.
  return clean.length === 1 && clean[0]!.includes(",") ? `${clean[0]}\n` : clean.join("\n");
}
