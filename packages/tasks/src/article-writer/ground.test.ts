import { describe, it, expect } from "vitest";
import { groundSpecifics, renderCitations } from "./ground.js";

const SRC = [{ id: 1, url: "https://official.example/notice", text: "The application fee is 1,150 rupees for the general category. The last date to apply is 31 January 2026 and the exam starts on 12 March." }];

describe("groundSpecifics", () => {
  it("keeps a sentence whose numbers and words appear in the cited source", () => {
    const r = groundSpecifics("The general category application fee is 1150 rupees [S1].", SRC);
    expect(r.text).toBe("The general category application fee is 1150 rupees [S1].");
    expect(r).toMatchObject({ kept: 1, dropped: 0, used: [1] });
  });
  it("deletes a figure that is not in the source, a figure with no tag, and a tag that points at nothing", () => {
    const r = groundSpecifics("The fee is 999 rupees [S1]. The fee is 1150 rupees. The fee is 1150 rupees [S7]. Plain sentence here.", SRC);
    expect(r.text).toBe("Plain sentence here.");
    expect(r.dropped).toBe(3);
  });
  it("accepts a tag placed after the full stop and a thousands separator difference", () => {
    const r = groundSpecifics("The general category application fee is 1150 rupees. [S1]", SRC);
    expect(r.kept).toBe(1);
  });
  it("deletes a real number attached to an unrelated claim", () => {
    const r = groundSpecifics("Hostel allocation for toppers was 1150 students last year [S1].", SRC);
    expect(r.dropped).toBe(1);
  });
  it("deletes a citation-shaped parenthetical even without digits, and strips model markers", () => {
    const r = groundSpecifics("Rules changed (see the ministry circular). Other point [CHECK]. More [SOURCE NEEDED: x] text.", SRC);
    expect(r.text).not.toContain("ministry");
    expect(r.text).not.toContain("CHECK");
    expect(r.text).not.toContain("SOURCE NEEDED");
    expect(r.dropped).toBe(1);
  });
  it("leaves headings, code and blank lines alone, and removes table rows that are unsupported", () => {
    const md = "## Top 5 reasons?\n\n```\nprice = 40\n```\n\n| Item | Fee |\n|---|---|\n| General | 1150 [S1] |\n| Other | 77 |";
    const r = groundSpecifics(md, SRC);
    expect(r.text).toContain("## Top 5 reasons?");
    expect(r.text).toContain("price = 40");
    expect(r.text).toContain("| General | 1150 [S1] |");
    expect(r.text).not.toContain("77");
  });
  it("drops a paragraph that lost every sentence without leaving stray text, and keeps list items that survive", () => {
    const r = groundSpecifics("Intro line.\n\nFee is 5 rupees.\n\n- Fee 1150 rupees general category application [S1]\n- Another 55 point", SRC);
    expect(r.text).toBe("Intro line.\n\n\n- Fee 1150 rupees general category application [S1]".replace("\n\n\n", "\n\n"));
  });
  it("with no sources, removes every specific sentence", () => {
    const r = groundSpecifics("General idea. It rose 12 percent in 2024. Another idea.", []);
    expect(r.text).toBe("General idea. Another idea.");
  });
});

describe("renderCitations", () => {
  it("numbers tags by first use and appends a Sources list", () => {
    const two = [...SRC, { id: 2, url: "https://official.example/other", text: "x" }];
    const out = renderCitations("A [S2]. B [S1]. C [S2].", two, "2026-12-08");
    expect(out).toBe("A [1]. B [2]. C [1].\n\n## Sources\n\n1. https://official.example/other (read 2026-12-08)\n2. https://official.example/notice (read 2026-12-08)");
  });
  it("adds nothing when no source was used", () => {
    expect(renderCitations("Plain.", SRC, "2026-12-08")).toBe("Plain.");
  });
});
