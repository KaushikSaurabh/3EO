// Fact grounding, enforced in code. The writer is given numbered source passages and told it may state a figure,
// date or cited document only if a passage supports it, tagging the sentence [S1], [S2]... This keeps a specific
// sentence ONLY when (a) it cites a real passage, (b) every number in it appears in that passage, and (c) most of
// its content words appear there too (so a real number is not hung on an unrelated claim). Anything else that
// carries a figure or a citation is deleted: the article ships without it, no human gap-filling needed.
//
// ponytail: only digits and citation-shaped parentheticals count as "specific". A named but number-free claim
// ("the agency announced...") is not caught. Add a named-entity check if the model starts doing that.

export interface GroundSource { id: number; url: string; text: string }
export interface GroundResult { text: string; kept: number; dropped: number; used: number[] }

const TAG = /\[S(\d+)\]/g;
const DIGIT = /\d/;
const CITATION = /\((?:[^()]*\b)?(?:report|memo|survey|notification|guidelines?|press release|study|circular|statistics|ministry|commission|authority|council|agency)\b[^()]*\)/i;
const MARKER = /\s*\[(?:CHECK|SOURCE NEEDED[^\]]*)\]/gi;
const LIST_PREFIX = /^\s*(?:\d+[.)]|[-*+])\s+/;
const TABLE_RULE = /^\s*\|?[\s:|-]+\|?\s*$/;
const SENTENCE_BREAK = /(?<=[.!?]["”')\]]?)\s+(?=["“'(\[]?[A-Z0-9])/;
const MIN_OVERLAP = 0.4;

const specific = (s: string) => DIGIT.test(s) || CITATION.test(s);
const flat = (s: string) => s.toLowerCase().replace(/(\d),(?=\d{3})/g, "$1");
const numbersIn = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/(\d),(?=\d{3})/g, "$1").replace(/[.,]+$/, ""));
const words = (s: string) => [...new Set((s.toLowerCase().match(/[a-z]{5,}/g) ?? []))];
const hasNumber = (haystack: string, n: string) => new RegExp(`(?<![\\d.])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d])`).test(haystack);

function supported(sentence: string, ids: number[], byId: Map<number, string>): boolean {
  const texts = ids.map((i) => byId.get(i)).filter((t): t is string => typeof t === "string");
  if (texts.length === 0) return false; // no tag, or a tag that points at nothing
  const hay = texts.map(flat).join("\n");
  const bare = sentence.replace(TAG, "");
  if (!numbersIn(bare).every((n) => hasNumber(hay, n))) return false;
  const w = words(bare);
  if (w.length === 0) return true;
  return w.filter((x) => hay.includes(x)).length / w.length >= MIN_OVERLAP;
}

export function groundSpecifics(markdown: string, sources: GroundSource[]): GroundResult {
  const byId = new Map(sources.map((s) => [s.id, s.text]));
  let kept = 0, dropped = 0;
  const used = new Set<number>();
  let inFence = false;

  // Decide one sentence (or table row). Returns the text to keep, or null to delete it.
  const decide = (raw: string): string | null => {
    const clean = raw.replace(MARKER, "").trim();
    if (!clean) return null;
    const ids = [...clean.matchAll(TAG)].map((m) => Number(m[1]));
    if (!specific(clean.replace(TAG, ""))) return clean.replace(TAG, (t, id) => (byId.has(Number(id)) ? t : "")).trim();
    if (supported(clean, ids, byId)) { kept++; ids.forEach((i) => byId.has(i) && used.add(i)); return clean.replace(TAG, (t, id) => (byId.has(Number(id)) ? t : "")); }
    dropped++;
    return null;
  };

  const out: string[] = [];
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) { inFence = !inFence; out.push(line); continue; }
    if (inFence || !trimmed || trimmed.startsWith("#")) { out.push(line); continue; }
    if (trimmed.startsWith("|")) {
      if (TABLE_RULE.test(trimmed)) { out.push(line); continue; }
      const row = decide(trimmed);
      if (row !== null) out.push(row.endsWith("|") ? row : `${row} |`);
      continue;
    }
    // "claim. [S1]" -> "claim [S1]." so a tag stays with its own sentence
    const body = line.replace(LIST_PREFIX, "").replace(/([.!?])\s+(\[S\d+\])/g, " $2$1");
    const prefix = line.slice(0, line.length - line.replace(LIST_PREFIX, "").length);
    const keep = body.split(SENTENCE_BREAK).map(decide).filter((s): s is string => s !== null);
    if (keep.length > 0) out.push(prefix + keep.join(" "));
    else if (!prefix) out.push(""); // a paragraph that lost every sentence leaves no stray text behind
  }
  const text = out.join("\n").replace(/\n{3,}/g, "\n\n");
  return { text, kept, dropped, used: [...used].sort((a, b) => a - b) };
}

/** [S2] becomes [1], [2]... in order of first use, with a Sources list at the end. */
export function renderCitations(text: string, sources: GroundSource[], retrieved: string): string {
  const order: number[] = [];
  const withNumbers = text.replace(TAG, (_t, id) => {
    const n = Number(id);
    if (!order.includes(n)) order.push(n);
    return `[${order.indexOf(n) + 1}]`;
  });
  if (order.length === 0) return withNumbers.trimEnd();
  const lines = order.map((id, i) => `${i + 1}. ${sources.find((s) => s.id === id)?.url ?? ""} (read ${retrieved})`);
  return `${withNumbers.trimEnd()}\n\n## Sources\n\n${lines.join("\n")}`;
}
