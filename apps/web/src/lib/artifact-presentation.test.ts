import { describe, expect, it } from "vitest";
import { artifactPayload, isArtifactId, studioQuery, studioPageHref } from "./artifact-presentation";

describe("artifact content selection", () => {
  it("uses recorded draft text and ignores the inline storage marker", () => {
    expect(artifactPayload({ content: "# Real draft\n\nRecorded text.", storage_ref: "inline" }))
      .toEqual({ type: "text", text: "# Real draft\n\nRecorded text." });
  });
  it("does not replace a non-null empty draft with storage content", () => {
    expect(artifactPayload({ content: "", storage_ref: '{"headline":"Other content"}' }))
      .toEqual({ type: "text", text: "" });
  });
  it("parses structured inline data only when content is null", () => {
    expect(artifactPayload({ content: null, storage_ref: '{"items":[{"url":"https://example.com","count":0}],"checked":false}' }))
      .toEqual({ type: "structured", value: { items: [{ url: "https://example.com", count: 0 }], checked: false } });
  });
  it("keeps valid JSON null distinct from an unreadable payload", () => {
    expect(artifactPayload({ content: null, storage_ref: "null" })).toEqual({ type: "structured", value: null });
  });
  it.each(["inline", "", "{invalid", "https://example.com/payload.json"])("reports unreadable storage data (%s), without fetching it", storage_ref => {
    expect(artifactPayload({ content: null, storage_ref })).toEqual({ type: "invalid", recorded: storage_ref });
  });
});

describe("Studio navigation", () => {
  it("defaults to unfiltered page one and normalizes invalid status/page", () => {
    expect(studioQuery({ status: "deployed", page: "-1" })).toEqual({ kind: undefined, status: undefined, page: 1 });
  });
  it("retains exact kind/status filters and uses the first query value", () => {
    expect(studioQuery({ kind: ["blog_post_draft", "other"], status: "lint_failed", page: "2" }))
      .toEqual({ kind: "blog_post_draft", status: "lint_failed", page: 2 });
  });
  it("preserves encoded filters across pagination", () => {
    expect(studioPageHref({ kind: "custom & kind", status: "pending_review" }, 3))
      .toBe("/studio?kind=custom+%26+kind&status=pending_review&page=3");
    expect(studioPageHref({}, 1)).toBe("/studio");
  });
  it("rejects malformed IDs before a database UUID cast", () => {
    expect(isArtifactId("87a67a70-0cef-4ea8-8197-9d8cd29440db")).toBe(true);
    expect(isArtifactId("not-a-uuid")).toBe(false);
  });
});

import { countCheckMarkers, emphasiseCheckMarkers, splitStructureNotes } from "./artifact-presentation";

describe("review aids for drafts", () => {
  it("counts and emphasises [CHECK] markers without touching the stored text", () => {
    const text = "Visas fell 12% [CHECK]. Another claim [CHECK] here.";
    expect(countCheckMarkers(text)).toBe(2);
    expect(countCheckMarkers("no markers")).toBe(0);
    expect(emphasiseCheckMarkers(text)).toBe("Visas fell 12% **[CHECK]**. Another claim **[CHECK]** here.");
    expect(emphasiseCheckMarkers("no markers")).toBe("no markers");
  });

  it("counts and emphasises [SOURCE NEEDED: ...] research gaps like [CHECK] markers", () => {
    const text = "A point [SOURCE NEEDED: the 2025 intake number]. Another claim [CHECK]. A third [source needed: a survey].";
    expect(countCheckMarkers(text)).toBe(3);
    expect(emphasiseCheckMarkers(text)).toBe("A point **[SOURCE NEEDED: the 2025 intake number]**. Another claim **[CHECK]**. A third **[source needed: a survey]**.");
  });

  it("separates the writing check from the structure notes", () => {
    const stored = "0 high-severity tell(s).\n\nStructure notes for the reviewer (the draft does not fully meet the house structure):\n- H2 'X' does not end in a question mark.\n- Conclusion is 120 words.";
    expect(splitStructureNotes(stored)).toEqual({
      check: "0 high-severity tell(s).",
      notes: ["H2 'X' does not end in a question mark.", "Conclusion is 120 words."],
    });
  });

  it("returns the output unchanged when there are no structure notes", () => {
    expect(splitStructureNotes("0 high-severity tell(s).")).toEqual({ check: "0 high-severity tell(s).", notes: [] });
    expect(splitStructureNotes("")).toEqual({ check: "", notes: [] });
  });
});
