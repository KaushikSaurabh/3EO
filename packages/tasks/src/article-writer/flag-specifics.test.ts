import { describe, it, expect } from "vitest";
import { flagUnsourcedSpecifics } from "./flag-specifics.js";

const flag = (s: string) => flagUnsourcedSpecifics(s);

describe("flagUnsourcedSpecifics", () => {
  it("marks a sentence with a figure, and leaves a sentence without one alone", () => {
    const r = flag("Paper I falls from 100 to 80 items. The test checks reasoning skills.");
    expect(r.text).toBe("Paper I falls from 100 to 80 items. [CHECK] The test checks reasoning skills.");
    expect(r.flagged).toBe(1);
  });

  it("flags invented citations, which always carry a year (the failure seen in the first real draft)", () => {
    const r = flag("The UGC released a notification on 10 March 2026 (UGC press release 2026). Candidates should read it.");
    expect(r.text).toContain("(UGC press release 2026). [CHECK]");
    expect(r.flagged).toBe(1);
  });

  it("flags an invented citation even when it has no year or number in it", () => {
    const r = flag("The CBT platform replaces the old mode (NTA technical report). Candidates should practise online. A third point (see the Ministry guidelines) follows.");
    expect(r.text).toBe("The CBT platform replaces the old mode (NTA technical report). [CHECK] Candidates should practise online. A third point (see the Ministry guidelines) follows. [CHECK]");
    expect(r.flagged).toBe(2);
  });

  it("does not flag an ordinary parenthetical that names no document or body", () => {
    expect(flag("The exam (also called NET) tests aptitude and subject knowledge.").flagged).toBe(0);
  });

  it("does not mark a sentence twice, and is idempotent", () => {
    const once = flag("Visas fell 12 % in 2025. Another claim of 40 % here. Plain sentence.");
    expect(once.flagged).toBe(2);
    const twice = flag(once.text);
    expect(twice.text).toBe(once.text);
    expect(twice.flagged).toBe(0);
  });

  it("respects a marker the model already wrote, whether before or after the full stop", () => {
    expect(flag("Claim of 12 % [CHECK].").flagged).toBe(0);
    expect(flag("Claim of 12 %. [CHECK]").flagged).toBe(0);
    expect(flag("Needs a figure here [SOURCE NEEDED: the 2025 intake number] to be useful.").flagged).toBe(0);
  });

  it("a marked sentence does not hide an unmarked one next to it", () => {
    const r = flag("First claim of 5 %. [CHECK] Second claim of 7 % with no marker.");
    expect(r.flagged).toBe(1);
    expect(r.text).toBe("First claim of 5 %. [CHECK] Second claim of 7 % with no marker. [CHECK]");
  });

  it("leaves headings alone, even with numbers in them", () => {
    const r = flag("# What changed in 2026?\n\n## How did the 2025 format work?\n\nPlain text.");
    expect(r.text).toBe("# What changed in 2026?\n\n## How did the 2025 format work?\n\nPlain text.");
    expect(r.flagged).toBe(0);
  });

  it("handles list items without treating the list number as a figure", () => {
    const r = flag("1. Read the notice.\n2. Check the 2026 dates.\n- Plain bullet\n- Bullet with 30 marks");
    expect(r.text).toBe("1. Read the notice.\n2. Check the 2026 dates. [CHECK]\n- Plain bullet\n- Bullet with 30 marks [CHECK]");
    expect(r.flagged).toBe(2);
  });

  it("marks a table row with figures once, inside its last cell, and skips the header rule and rows without figures", () => {
    const table = "| Feature | 2025 | 2026 |\n|---|---|---|\n| Papers | 2 | 2 |\n| Mode | Paper | Online |";
    const r = flag(table);
    expect(r.text.split("\n")).toEqual([
      "| Feature | 2025 | 2026 [CHECK] |",
      "|---|---|---|",
      "| Papers | 2 | 2 [CHECK] |",
      "| Mode | Paper | Online |",
    ]);
    expect(r.flagged).toBe(2);
  });

  it("keeps blank lines, code fences and the exact line structure", () => {
    const src = "# T\n\nOne 1 claim.\n\n```\ncode 42\n```\n\nEnd.";
    const r = flag(src);
    expect(r.text.split("\n").length).toBe(src.split("\n").length);
    expect(r.text).toContain("```\ncode 42\n```");
    expect(r.flagged).toBe(1);
  });

  it("copes with empty input and text with no figures at all", () => {
    expect(flag("")).toEqual({ text: "", flagged: 0 });
    expect(flag("Entirely general text. Nothing specific here.")).toEqual({ text: "Entirely general text. Nothing specific here.", flagged: 0 });
  });
});
