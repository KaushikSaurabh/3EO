import { describe, it, expect, vi, beforeEach } from "vitest";
import type { StepContext } from "../types.js";

const net = vi.hoisted(() => ({ probe: vi.fn(), excerpt: vi.fn() }));
vi.mock("@3eo/integrations", async (orig) => ({ ...(await orig<typeof import("@3eo/integrations")>()), probeDomain: net.probe, getWebsiteExcerpt: net.excerpt }));
import { trustedSourceDiscoveryTask } from "./index.js";

const step = trustedSourceDiscoveryTask.steps[0]!;
const input = { runId: "r1", baseUrl: "https://edunews.test", brandName: "EduNews", keywords: ["ugc net"] };

function ctxWith(llmContent: string | null, saved: string | null) {
  const inserted: Array<{ table: string; values: Record<string, unknown> }> = [];
  const draftWithLintGate = vi.fn().mockResolvedValue({ content: llmContent ?? "" });
  const sel = { select: () => sel, where: () => sel, executeTakeFirst: async () => (saved === null ? undefined : { property_id: saved }) };
  const upd = { set: () => upd, where: () => upd, execute: async () => [] };
  const ctx = {
    tenantId: "t1", logger: { info: vi.fn(), warn: vi.fn() }, clients: { llm: { draftWithLintGate } },
    db: {
      selectFrom: () => sel, updateTable: () => upd,
      insertInto: (table: string) => ({ values: (values: Record<string, unknown>) => { inserted.push({ table, values }); return { execute: async () => [] }; } }),
    },
  } as unknown as StepContext;
  return { ctx, inserted, draftWithLintGate };
}

describe("trusted-source-discovery", () => {
  beforeEach(() => { net.probe.mockReset(); net.excerpt.mockReset(); net.excerpt.mockResolvedValue("Exam news"); });

  it("leaves a saved list alone and spends no model call", async () => {
    const { ctx, inserted, draftWithLintGate } = ctxWith("{}", "nta.ac.in");
    expect(await step.run(ctx, input)).toMatchObject({ adopted: 0, skipped: "already_set" });
    expect(draftWithLintGate).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it("adopts only verified official domains, and only suggests the rest", async () => {
    net.probe.mockImplementation(async (d: string) => d !== "madeup.gov.in");
    const json = JSON.stringify({ sources: [{ domain: "https://www.nta.ac.in/x" }, { domain: "ugc.gov.in" }, { domain: "madeup.gov.in" }, { domain: "bigblog.com" }, { domain: "not a domain" }] });
    const { ctx, inserted } = ctxWith("```json\n" + json + "\n```", null);
    expect(await step.run(ctx, input)).toEqual({ adopted: 2, suggested: 1 });
    const prop = inserted.find((i) => i.table === "tenant_properties")!.values;
    expect(prop).toMatchObject({ provider: "content", property_type: "trusted_sources", property_id: "nta.ac.in\nugc.gov.in" });
    const finding = JSON.parse(inserted.find((i) => i.table === "findings")!.values.detail as string);
    expect(finding).toEqual({ adopted: ["nta.ac.in", "ugc.gov.in"], suggested: ["bigblog.com"], unverified: 1 });
  });

  it("adopts nothing, but records the suggestion, when nothing official verifies", async () => {
    net.probe.mockResolvedValue(true);
    const { ctx, inserted } = ctxWith(JSON.stringify({ sources: [{ domain: "bigblog.com" }] }), "  ");
    expect(await step.run(ctx, input)).toEqual({ adopted: 0, suggested: 1 });
    expect(inserted.some((i) => i.table === "tenant_properties")).toBe(false);
  });

  it("fails clearly when the model does not return JSON", async () => {
    const { ctx } = ctxWith("I cannot help", null);
    await expect(step.run(ctx, input)).rejects.toThrow("did not return JSON");
  });
});
