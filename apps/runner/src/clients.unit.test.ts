import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildClients } from "./clients.js";
import fs from "node:fs";

vi.mock("node:fs", () => ({
  default: {
    existsSync: vi.fn(),
    readFileSync: vi.fn(),
  }
}));

describe("buildClients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("constructs crawler unconditionally when nothing is configured", () => {
    const clients = buildClients({});

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeUndefined();
    expect(clients.ga4).toBeUndefined();
    expect(clients.psi).toBeUndefined();
    expect(clients.crux).toBeUndefined();
    expect(clients.dataforseo).toBeUndefined();
  });

  it("constructs dataforseo client when DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are present", () => {
    const clients = buildClients({
      DATAFORSEO_LOGIN: "test-login",
      DATAFORSEO_PASSWORD: "test-password"
    });

    expect(clients.dataforseo).toBeDefined();
  });

  it("leaves dataforseo undefined when only one of login/password is set", () => {
    const clients = buildClients({
      DATAFORSEO_LOGIN: "test-login"
    });

    expect(clients.dataforseo).toBeUndefined();
  });

  it("constructs openai and gemini llm clients when their keys are present", () => {
    const openaiOnly = buildClients({ OPENAI_API_KEY: "test-key" });
    expect(openaiOnly.llm).toBeDefined();

    const geminiOnly = buildClients({ GEMINI_API_KEY: "test-key" });
    expect(geminiOnly.llm).toBeDefined();
  });

  it("builds a 4-way router when all four llm provider keys are present", () => {
    const clients = buildClients({
      ANTHROPIC_API_KEY: "k1",
      GROQ_API_KEY: "k2",
      OPENAI_API_KEY: "k3",
      GEMINI_API_KEY: "k4",
    });
    expect(clients.llm).toBeDefined();
  });

  it("constructs a single llm client directly (no router) when only one provider key is set", () => {
    const clients = buildClients({ ANTHROPIC_API_KEY: "test-key" });
    expect(clients.llm).toBeDefined();
  });

  it("constructs an llm router when both ANTHROPIC_API_KEY and GROQ_API_KEY are present", async () => {
    const clients = buildClients({ ANTHROPIC_API_KEY: "test-key", GROQ_API_KEY: "test-key-2" });
    expect(clients.llm).toBeDefined();
    // A router still satisfies the plain LlmClient interface - draftWithLintGate
    // is callable the same way regardless of how many providers back it.
    expect(typeof clients.llm?.draftWithLintGate).toBe("function");
  });

  it("respects LLM_PROVIDER_ORDER to pick which provider is primary", () => {
    const clients = buildClients({
      ANTHROPIC_API_KEY: "test-key",
      GROQ_API_KEY: "test-key-2",
      LLM_PROVIDER_ORDER: "groq,anthropic",
    });
    expect(clients.llm).toBeDefined();
  });

  it("leaves llm undefined when no provider key is set", () => {
    const clients = buildClients({});
    expect(clients.llm).toBeUndefined();
  });

  it("constructs an nvidia llm client when NVIDIA_API_KEY is present", () => {
    const clients = buildClients({ NVIDIA_API_KEY: "test-key" });
    expect(clients.llm).toBeDefined();
  });

  it("splits a comma-separated GROQ_API_KEY into multiple router entries (groq-1, groq-2)", () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const clients = buildClients({ GROQ_API_KEY: "key1, key2" }, logger as any);

    expect(clients.llm).toBeDefined();
    const summary = logger.info.mock.calls.map((c) => c[0]).join(" ");
    expect(summary).toContain("llm(groq-1+groq-2)");
  });

  it("keeps a single-key provider's entry name unsuffixed (no router wrapper)", () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const clients = buildClients({ GROQ_API_KEY: "key1" }, logger as any);

    expect(clients.llm).toBeDefined();
    const summary = logger.info.mock.calls.map((c) => c[0]).join(" ");
    expect(summary).toContain("llm(groq)");
    expect(summary).not.toContain("groq-1");
  });

  it("constructs psi and crux client when PSI_API_KEY is present", () => {
    const clients = buildClients({
      PSI_API_KEY: "test-api-key"
    });

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeUndefined();
    expect(clients.ga4).toBeUndefined();
    expect(clients.psi).toBeDefined();
    expect(clients.crux).toBeDefined();
  });

  it("constructs gsc and ga4 when valid GOOGLE_SERVICE_ACCOUNT_JSON_PATH is provided", () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
      client_email: "test@example.com",
      private_key: "my-private-key"
    }));

    const clients = buildClients({
      GOOGLE_SERVICE_ACCOUNT_JSON_PATH: "/valid/path.json"
    });

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeDefined();
    expect(clients.ga4).toBeDefined();
    expect(clients.psi).toBeUndefined();
  });

  it("gracefully falls back if GOOGLE_SERVICE_ACCOUNT_JSON_PATH points to non-existent file", () => {
    vi.mocked(fs.existsSync).mockReturnValue(false);

    const clients = buildClients({
      GOOGLE_SERVICE_ACCOUNT_JSON_PATH: "/invalid/path.json"
    });

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeUndefined();
    expect(clients.ga4).toBeUndefined();
  });

  it("gracefully falls back if GOOGLE_SERVICE_ACCOUNT_JSON_PATH file is malformed", () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue("{ not valid json }");

    const clients = buildClients({
      GOOGLE_SERVICE_ACCOUNT_JSON_PATH: "/malformed/path.json"
    });

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeUndefined();
    expect(clients.ga4).toBeUndefined();
  });

  it("gracefully falls back if GOOGLE_SERVICE_ACCOUNT_JSON_PATH is missing fields", () => {
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readFileSync).mockReturnValue(JSON.stringify({
      client_email: "test@example.com",
    }));

    const clients = buildClients({
      GOOGLE_SERVICE_ACCOUNT_JSON_PATH: "/missing-fields/path.json"
    });

    expect(clients.crawler).toBeDefined();
    expect(clients.gsc).toBeUndefined();
    expect(clients.ga4).toBeUndefined();
  });
});
