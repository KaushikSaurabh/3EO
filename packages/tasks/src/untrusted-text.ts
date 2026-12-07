// Search queries are public input: anyone can search a string and show up in Search Console. Only short, plain,
// single-line questions reach the model, and the prompt labels them as data. Applied to every question source.
const MARKUP = /[<>`{}[\]|\\]/;
const LINK = /(https?:|www\.|:[/][/]|\b[a-z0-9-]+\.\b(com|net|org|io|in|co|xyz|ru|cn)\b)/i;
const INSTRUCTION = /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instructions?|prompts?|rules?|above|previous)\b|\b(system prompt|you are now|act as|pretend to be|new instructions?|as an ai)\b/i;
export function usableQuestion(raw: string): string | null {
  const q = raw.replace(/\s+/g, " ").trim();
  if (q.length < 8 || q.length > 120) return null;
  if (MARKUP.test(q) || LINK.test(q) || INSTRUCTION.test(q)) return null;
  return q;
}
