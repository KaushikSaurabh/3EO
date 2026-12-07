import { describe, expect, it } from "vitest";
import { formatList, parseList } from "./property-lists.js";

describe("property list format", () => {
  it("still reads the legacy comma format exactly as before", () => {
    expect(parseList("chatgpt, claude,perplexity")).toEqual(["chatgpt", "claude", "perplexity"]);
    expect(parseList("What is the best seo software?, Review 3eo")).toEqual(["What is the best seo software?", "Review 3eo"]);
    expect(parseList("")).toEqual([]);
    expect(parseList(" , ,")).toEqual([]);
  });

  it("round-trips items that contain commas, which the comma format cannot", () => {
    const prompts = ["summarize the visa rejections across the us, uk, canada, and australia.", "who ranks best for UGC NET prep?"];
    expect(parseList(formatList(prompts))).toEqual(prompts);
  });

  it("round-trips a single item that contains commas", () => {
    const one = ["Johnson, Smith and Partners"];
    expect(parseList(formatList(one))).toEqual(one);
  });

  it("trims, drops blanks and reads CRLF", () => {
    expect(parseList("  a  \r\n\r\n b \r\n")).toEqual(["a", "b"]);
    expect(formatList(["  a ", "", "b"])).toBe("a\nb");
  });

  it("refuses to store an item containing a line break", () => {
    expect(() => formatList(["one\ntwo"])).toThrow(/line breaks/);
  });
});
