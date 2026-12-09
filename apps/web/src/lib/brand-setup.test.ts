import { describe, expect, it } from "vitest";
import { AI_PLATFORMS, buildSetupDraft, normalizeDomain, parseSetupForm, validateSetup, type SetupValue } from "./brand-setup";

const valid: SetupValue = {
  brandNames: ["EduNews Today", "EduNews"],
  competitors: [{ name: "Inside Higher Ed", domain: "https://www.InsideHigherEd.com/news" }],
  prompts: ["summarize the visa rejections across the us, uk, canada, and australia."],
  platforms: ["chatgpt", "claude"],
};

describe("normalizeDomain", () => {
  it.each([
    ["https://www.InsideHigherEd.com/news?x=1#y", "insidehighered.com"],
    ["edsurge.com", "edsurge.com"],
    ["  HTTP://Chronicle.com/  ", "chronicle.com"],
  ])("%s -> %s", (raw, expected) => expect(normalizeDomain(raw)).toBe(expected));
});

describe("validateSetup", () => {
  it("accepts a good setup and normalizes it", () => {
    const r = validateSetup(valid);
    expect(r.ok && r.value.competitors).toEqual([{ name: "Inside Higher Ed", domain: "insidehighered.com" }]);
  });

  it("dedupes names, domains and prompts case-insensitively", () => {
    const r = validateSetup({ ...valid, brandNames: ["EduNews", "edunews"], competitors: [{ name: "A", domain: "a.com" }, { name: "A again", domain: "A.COM" }], prompts: ["Same question here?", "same question here?"] });
    expect(r.ok && [r.value.brandNames.length, r.value.competitors.length, r.value.prompts.length]).toEqual([1, 1, 1]);
  });

  it.each([
    ["no brand name", { brandNames: [] }, /complete brand name/],
    ["bad domain", { competitors: [{ name: "X", domain: "not a domain" }] }, /domain is not valid/],
    ["domain without a dot", { competitors: [{ name: "X", domain: "localhost" }] }, /domain is not valid/],
    ["pipe in competitor name", { competitors: [{ name: "A | B", domain: "a.com" }] }, /name is not valid/],
    ["no prompts", { prompts: [] }, /at least one prompt/],
    ["too-short prompt", { prompts: ["hi"] }, /8 to 300/],
    ["multi-line prompt", { prompts: ["line one\nline two here"] }, /8 to 300/],
    ["no platform", { platforms: [] }, /at least one AI platform/],
    ["unknown platform only", { platforms: ["myspace"] }, /at least one AI platform/],
  ])("rejects %s", (_name, patch, message) => {
    const r = validateSetup({ ...valid, ...(patch as Partial<SetupValue>) });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(message as RegExp);
  });

  it("drops unknown platforms but keeps the known ones", () => {
    const r = validateSetup({ ...valid, platforms: ["chatgpt", "myspace"] });
    expect(r.ok && r.value.platforms).toEqual(["chatgpt"]);
  });

  it("limits list sizes", () => {
    expect(validateSetup({ ...valid, prompts: Array.from({ length: 26 }, (_, i) => `a valid prompt number ${i}`) }).ok).toBe(false);
    expect(validateSetup({ ...valid, competitors: Array.from({ length: 16 }, (_, i) => ({ name: `C${i}`, domain: `c${i}.com` })) }).ok).toBe(false);
  });
});

describe("parseSetupForm", () => {
  it("combines ticked suggestions with the person's own lines", () => {
    const f = new FormData();
    f.set("brandNames", "EduNews Today\r\n\r\nEduNews\n");
    f.append("competitor", "Inside Higher Ed | insidehighered.com");
    f.set("competitorExtra", "My Rival | rival.org\nBare name only");
    f.append("prompt", "ticked prompt, with a comma?");
    f.set("promptExtra", "my own prompt question\n");
    f.append("platform", "chatgpt"); f.append("platform", "grok");
    const v = parseSetupForm(f);
    expect(v.brandNames).toEqual(["EduNews Today", "EduNews"]);
    expect(v.competitors).toEqual([
      { name: "Inside Higher Ed ", domain: " insidehighered.com" },
      { name: "My Rival ", domain: " rival.org" },
      { name: "Bare name only", domain: "" },
    ]);
    expect(v.prompts).toEqual(["ticked prompt, with a comma?", "my own prompt question"]);
    expect(v.platforms).toEqual(["chatgpt", "grok"]);
  });

  it("a competitor line with no domain is rejected by validation, not silently dropped", () => {
    const f = new FormData();
    f.set("brandNames", "X Brand"); f.set("competitorExtra", "Bare name only"); f.set("promptExtra", "a valid prompt question"); f.append("platform", "claude");
    const r = validateSetup(parseSetupForm(f));
    expect(r.ok).toBe(false);
  });
});

describe("buildSetupDraft", () => {
  const suggestion = {
    aliases: ["EduNews", "edunews", "Edu News"],
    competitors: [{ name: "Inside Higher Ed", domains: ["insidehighered.com"] }, { name: "Broken", domains: ["not a domain"] }, { name: "NoDomains", domains: [] }],
    prompts: ["suggested prompt one", "Suggested Prompt Two"],
  };
  const empty = { brandNames: [], competitors: [], prompts: [], platforms: [], trustedSources: [] };

  it("first time: the app's suggestions start ticked, all platforms ticked, junk dropped", () => {
    const d = buildSetupDraft(empty, suggestion);
    expect(d.hasSuggestion).toBe(true);
    expect(d.brandNames).toBe("EduNews\nEdu News");
    expect(d.competitors).toEqual([{ name: "Inside Higher Ed", domain: "insidehighered.com", checked: true, suggested: true }]);
    expect(d.prompts.every((p) => p.checked)).toBe(true);
    expect(d.platforms).toHaveLength(AI_PLATFORMS.length);
    expect(d.platforms.every((p) => p.checked)).toBe(true);
  });

  it("once saved: saved values are ticked, new suggestions are offered unticked, nothing is duplicated", () => {
    const saved = { brandNames: ["EduNews Today"], competitors: [{ name: "Inside Higher Ed", domain: "insidehighered.com" }], prompts: ["suggested prompt one"], platforms: ["claude"], trustedSources: [] };
    const d = buildSetupDraft(saved, { ...suggestion, competitors: [...suggestion.competitors, { name: "EdSurge", domains: ["edsurge.com"] }] });
    expect(d.brandNames).toBe("EduNews Today");
    expect(d.competitors.map((c) => [c.domain, c.checked])).toEqual([["insidehighered.com", true], ["edsurge.com", false]]);
    expect(d.prompts.map((p) => [p.prompt, p.checked])).toEqual([["suggested prompt one", true], ["Suggested Prompt Two", false]]);
    expect(d.platforms.filter((p) => p.checked).map((p) => p.id)).toEqual(["claude"]);
  });

  it("works with no research at all", () => {
    const d = buildSetupDraft(empty, null);
    expect(d.hasSuggestion).toBe(false);
    expect(d.competitors).toEqual([]);
  });
});

describe("trusted source sites", () => {
  it("accepts domains, rejects junk and more than five", () => {
    expect(validateSetup({ ...valid, trustedSources: ["nta.ac.in"] })).toMatchObject({ ok: true });
    expect(validateSetup({ ...valid, trustedSources: ["not a domain"] })).toMatchObject({ ok: false, code: "trusted_source_domain" });
    expect(validateSetup({ ...valid, trustedSources: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"] })).toMatchObject({ ok: false, code: "trusted_sources_limit" });
  });
  it("is read from the form, one per line", () => {
    const form = new FormData(); form.set("trustedSources", "nta.ac.in\n ugc.gov.in \n");
    expect(parseSetupForm(form).trustedSources).toEqual(["nta.ac.in", "ugc.gov.in"]);
  });
});
