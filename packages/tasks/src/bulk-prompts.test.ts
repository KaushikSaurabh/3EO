import { describe, it, expect } from "vitest";
import { parseBulkPrompts, describeSkipped } from "./bulk-prompts.js";

describe("bulk-prompts", () => {
  describe("parseBulkPrompts", () => {
    it("parses lines correctly and drops blanks", () => {
      const result = parseBulkPrompts("prompt1\n\nprompt2  \n \n");
      expect(result.added).toEqual(["prompt1", "prompt2"]);
      expect(result.skipped.blank).toBe(3); // \n\n (1 blank), \n \n (2 blanks) -> wait, split by \r?\n gives 5 elements: prompt1, "", prompt2, "", "" -> blanks = 3
    });

    it("deduplicates within paste and ignores case/whitespace", () => {
      const result = parseBulkPrompts("hello world\nHello  World\nHELLO WORLD");
      expect(result.added).toEqual(["hello world"]);
      expect(result.skipped.duplicateInPaste).toEqual(["Hello  World", "HELLO WORLD"]);
    });

    it("deduplicates against existing prompts", () => {
      const result = parseBulkPrompts("prompt1\nprompt2", { existing: ["Prompt1"] });
      expect(result.added).toEqual(["prompt2"]);
      expect(result.skipped.duplicateOfExisting).toEqual(["prompt1"]);
    });

    it("stops adding when limit is reached", () => {
      const result = parseBulkPrompts("a\nb\nc\nd", { limit: 2 });
      expect(result.added).toEqual(["a", "b"]);
      expect(result.skipped.overCapacity).toEqual(["c", "d"]);
    });

    it("accounts for existing items in capacity check", () => {
      const result = parseBulkPrompts("a\nb\nc\nd", { existing: ["x"], limit: 2 });
      expect(result.added).toEqual(["a"]);
      expect(result.skipped.overCapacity).toEqual(["b", "c", "d"]);
    });
  });

  describe("describeSkipped", () => {
    it("returns null if nothing was skipped", () => {
      expect(describeSkipped({ blank: 0, duplicateOfExisting: [], duplicateInPaste: [], overCapacity: [] })).toBeNull();
    });

    it("describes blanks", () => {
      expect(describeSkipped({ blank: 1, duplicateOfExisting: [], duplicateInPaste: [], overCapacity: [] })).toBe("Skipped 1 blank line.");
      expect(describeSkipped({ blank: 2, duplicateOfExisting: [], duplicateInPaste: [], overCapacity: [] })).toBe("Skipped 2 blank lines.");
    });

    it("describes duplicates", () => {
      expect(describeSkipped({ blank: 0, duplicateOfExisting: ["a"], duplicateInPaste: ["b"], overCapacity: [] })).toBe("Skipped 2 duplicates.");
    });

    it("describes both", () => {
        expect(describeSkipped({ blank: 2, duplicateOfExisting: ["a"], duplicateInPaste: ["b"], overCapacity: [] })).toBe("Skipped 2 duplicates and 2 blank lines.");
    });
  });
});
