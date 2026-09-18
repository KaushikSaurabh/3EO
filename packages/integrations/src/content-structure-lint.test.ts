import { describe, it, expect } from "vitest";
import { lintContentStructure, validateNoFabrication } from "./content-structure-lint.js";

describe("lintContentStructure", () => {
  it("passes a valid structure", () => {
    const validContent = `
# The Best Title

## What is this about?
This is the first paragraph of the first section. It has some words here to make it long.
We need a few more words to hit the minimum. Blah blah blah blah blah. Blah blah blah blah blah.
Blah blah blah blah blah. Blah blah blah blah blah. Blah blah blah blah blah. Blah blah blah blah blah.

This is the second paragraph. It also has words. Blah blah blah blah blah. Blah blah blah blah blah.
Blah blah blah blah blah. Blah blah blah blah blah. Blah blah blah blah blah. Blah blah blah blah blah.
That should be over 120 words for the section now. Let's make sure:
1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30
31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60
61 62 63 64 65 66 67 68 69 70 71 72 73 74 75 76 77 78 79 80 81 82 83 84 85 86 87 88 89 90
91 92 93 94 95 96 97 98 99 100 101 102 103 104 105 106 107 108 109 110 111 112 113 114 115 116 117 118 119 120

## Frequently Asked Questions

### Q: Why?
This is a short answer that must be between thirty and fifty words long. Let's count them out to make sure it hits the required length constraint properly without going over or under.

## Conclusion
This is the conclusion. It is short and sweet.
`;
    const res = lintContentStructure(validContent);
    expect(res.violations).toEqual([]);
    expect(res.passed).toBe(true);
    // It will have a warning for < 1800 words
    expect(res.warnings).toHaveLength(1);
  });

  it("fails if multiple H1s", () => {
    const res = lintContentStructure("# One\n# Two");
    expect(res.violations).toContain("Expected exactly 1 H1, found 2.");
    expect(res.passed).toBe(false);
  });

  it("fails if H2 does not end in a question mark", () => {
    const res = lintContentStructure("# Title\n## Bad Heading");
    expect(res.violations).toContain("H2 'Bad Heading' does not end in a question mark.");
  });

  it("fails if section under 120 words or 2 paragraphs", () => {
    const res = lintContentStructure("# Title\n## Why is this?\nOnly one short paragraph.");
    expect(res.violations).toContain("Section 'Why is this?' has 1 paragraph(s) (must be >= 2).");
    expect(res.violations).toContain("Section 'Why is this?' length is 4 words (must be 120+ words).");
  });

  it("fails if FAQ H2 is wrong", () => {
    const res = lintContentStructure("# Title\n## FAQs");
    expect(res.violations).toContain("FAQ H2 must be exactly \"Frequently Asked Questions\", found \"FAQs\".");
  });

  it("fails if FAQ H3 does not start with Q:", () => {
    const res = lintContentStructure("# Title\n## Frequently Asked Questions\n### What is it?\nAnswer here.");
    expect(res.violations).toContain("FAQ H3 'What is it?' does not start with 'Q:'.");
  });

  it("fails if conclusion is > 100 words or > 1 paragraph", () => {
    const res = lintContentStructure("# Title\n## Conclusion\nOne paragraph.\n\nTwo paragraphs.");
    expect(res.violations).toContain("Conclusion has 2 paragraphs (must be single paragraph).");
  });
});

describe("validateNoFabrication", () => {
  it("passes clean output with real faq questions", () => {
    const violations = validateNoFabrication(
      { faq: [{ q: "What is technical SEO?", a: "..." }] },
      ["What is technical SEO?"]
    );
    expect(violations).toEqual([]);
  });

  it("passes when faq is empty and no queries were available", () => {
    expect(validateNoFabrication({ faq: [] }, [])).toEqual([]);
    expect(validateNoFabrication({}, [])).toEqual([]);
  });

  it("flags a smuggled-in hero field, even an empty object", () => {
    const violations = validateNoFabrication({ hero: {} }, []);
    expect(violations).toContain("Output includes a 'hero' field - this must be omitted entirely, never populated or placeholder-filled.");
  });

  it("flags a smuggled-in author field", () => {
    const violations = validateNoFabrication({ author: [] }, []);
    expect(violations).toContain("Output includes an 'author' field - this must be omitted entirely, never populated or placeholder-filled.");
  });

  it("flags an invented FAQ question not in the allowed list", () => {
    const violations = validateNoFabrication(
      { faq: [{ q: "What is the meaning of life?", a: "..." }] },
      ["What is technical SEO?"]
    );
    expect(violations).toEqual([
      'FAQ question "What is the meaning of life?" does not match any real GSC query provided - FAQ questions must never be invented.',
    ]);
  });

  it("flags any FAQ question at all when no real queries were provided", () => {
    const violations = validateNoFabrication(
      { faq: [{ q: "Invented question?", a: "..." }] },
      []
    );
    expect(violations).toHaveLength(1);
  });

  it("matches case-insensitively and ignores a Q: prefix", () => {
    const violations = validateNoFabrication(
      { faq: [{ q: "Q: what IS technical seo?", a: "..." }] },
      ["What is technical SEO?"]
    );
    expect(violations).toEqual([]);
  });
});
