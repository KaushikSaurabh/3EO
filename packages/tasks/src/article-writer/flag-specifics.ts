// The writer has no web access, so any figure, date, percentage or count it states is something it cannot know.
// The model is told not to write them and to mark what it is unsure of, but a model cannot be trusted to flag its own
// inventions (the first real draft stated dozens of invented specifics with invented citations and marked three).
// So this runs in code on every draft: any sentence containing a digit, or a parenthetical that cites a document or
// body, and no marker gets [CHECK].
// A reviewer then sees the true number of claims to verify, instead of a confident-looking page.

const MARKER = /\[(?:CHECK|SOURCE NEEDED[^\]]*)\]/i;
const DIGIT = /\d/;
// A parenthetical that names a document or body is a citation, with or without a year.
const CITATION = /\((?:[^()]*\b)?(?:report|memo|survey|notification|guidelines?|press release|study|circular|statistics|ministry|commission|authority|council|agency)\b[^()]*\)/i;
const SPECIFIC = (s: string) => DIGIT.test(s) || CITATION.test(s);
const LIST_PREFIX = /^\s*(?:\d+[.)]|[-*+])\s+/;
const TABLE_RULE = /^\s*\|?[\s:|-]+\|?\s*$/;
// A sentence ends at . ! ? followed by space and something that starts a sentence. A marker after the full stop
// ("claim. [CHECK]") belongs to the sentence before it, so it is never the start of a new one.
const SENTENCE_BREAK = /(?<=[.!?]["”')\]]?|\[(?:CHECK|SOURCE NEEDED[^\]]*)\])\s+(?!\[(?:CHECK|SOURCE NEEDED))(?=["“'(\[]?[A-Z0-9])/;

export interface FlagResult { text: string; flagged: number }

export function flagUnsourcedSpecifics(markdown: string): FlagResult {
  let flagged = 0;
  let inFence = false;
  const out = markdown.split("\n").map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { inFence = !inFence; return line; }
    if (inFence || !trimmed || trimmed.startsWith("#")) return line; // code is not a claim; headings carry none
    if (trimmed.startsWith("|")) {
      // table row: flag it once, inside its last cell, unless it is the header rule or already marked
      if (TABLE_RULE.test(trimmed) || MARKER.test(trimmed) || !SPECIFIC(trimmed)) return line;
      flagged++;
      return line.replace(/\s*\|\s*$/, " [CHECK] |");
    }
    const body = line.replace(LIST_PREFIX, "");
    const prefix = line.slice(0, line.length - body.length);
    const sentences = body.split(SENTENCE_BREAK).map((s) => {
      if (!SPECIFIC(s) || MARKER.test(s)) return s;
      flagged++;
      return `${s.trimEnd()} [CHECK]`;
    });
    return prefix + sentences.join(" ");
  });
  return { text: out.join("\n"), flagged };
}
