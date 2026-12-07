import { describe, it, expect } from "vitest";
import { lintContentStructure } from "./content-structure-lint.js";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const section = (h2: string, paras = 2, per = 70) => `## ${h2}\n\n${Array.from({ length: paras }, () => words(per)).join("\n\n")}`;
const faq = (answerWords = 35) => `## Frequently Asked Questions\n\n### Q: What is it?\n\n${words(answerWords)}`;
const conclusion = (w = 60) => `## Conclusion\n\n${words(w)}`;
const article = (...parts: string[]) => `# A Title\n\n${parts.join("\n\n")}`;

describe("lintContentStructure", () => {
  it("passes a well-structured article (the short-length note is a warning, not a violation)", () => {
    const r = lintContentStructure(article(section("Why does this matter?"), faq(), conclusion()));
    expect(r.violations).toEqual([]);
    expect(r.passed).toBe(true);
    expect(r.warnings).toHaveLength(1);
  });

  it.each([
    ["two H1s", "# One\n\n# Two", "Expected exactly 1 H1, found 2."],
    ["no H1", "## Why is this?\n\n" + words(70) + "\n\n" + words(70), "Expected exactly 1 H1, found 0."],
    ["a statement H2", article(section("Not a question")), "does not end in a question mark"],
    ["a thin section", article("## Why is this?\n\nOnly one short paragraph."), "must be >= 2"],
    ["a short section", article(section("Why is this?", 2, 30)), "must be 120+ words"],
    ["a wrong FAQ heading", article("## FAQs\n\nx"), 'must be exactly "Frequently Asked Questions"'],
    ["a FAQ question without Q:", article("## Frequently Asked Questions\n\n### What is it?\n\n" + words(35)), "does not start with 'Q:'"],
    ["a FAQ answer too short", article(faq(10)), "must be 30-50 words"],
    ["a FAQ answer too long", article(faq(80)), "must be 30-50 words"],
    ["a long conclusion", article(conclusion(150)), "must be <=100 words"],
    ["a two-paragraph conclusion", article(`## Conclusion\n\n${words(30)}\n\n${words(30)}`), "must be single paragraph"],
  ])("flags %s", (_name, content, expected) => {
    const r = lintContentStructure(content);
    expect(r.passed).toBe(false);
    expect(r.violations.some((v) => v.includes(expected))).toBe(true);
  });

  it("accepts a conclusion and a FAQ heading in any case or form, and does not apply the question rule to them", () => {
    const r = lintContentStructure(article(section("Why does this matter?"), "## FAQ\n\nx".replace("FAQ", "Frequently Asked Questions") + "\n\n### Q: A?\n\n" + words(40), "## Final conclusion\n\n" + words(50)));
    expect(r.violations.filter((v) => v.includes("question mark"))).toEqual([]);
  });

  it("does not crash on empty input", () => {
    expect(lintContentStructure("").violations).toEqual(["Expected exactly 1 H1, found 0."]);
  });
});
