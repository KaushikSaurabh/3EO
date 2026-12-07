import { describe, it, expect, vi } from "vitest";
import { buildClients } from "./clients.js";

vi.mock("@3eo/integrations", async () => {
  const actual = await vi.importActual<typeof import("@3eo/integrations")>("@3eo/integrations");
  return {
    ...actual,
    createDataforseoClient: vi.fn((_login, _password, _limiter, _fetchFn, baseUrl) => ({ baseUrl })),
  };
});

describe("buildClients: DataForSEO sandbox fail-safe default", () => {
  const baseEnv = { DATAFORSEO_LOGIN: "user", DATAFORSEO_PASSWORD: "pass" };

  it("defaults to sandbox when DATAFORSEO_SANDBOX is unset", async () => {
    const { createDataforseoClient } = await import("@3eo/integrations");
    buildClients(baseEnv as unknown as NodeJS.ProcessEnv);
    expect(createDataforseoClient).toHaveBeenCalledWith(
      "user", "pass", undefined, undefined, "https://sandbox.dataforseo.com/v3"
    );
  });

  it("stays sandboxed on a typo/unexpected value instead of silently going live", async () => {
    const { createDataforseoClient } = await import("@3eo/integrations");
    vi.mocked(createDataforseoClient).mockClear();
    buildClients({ ...baseEnv, DATAFORSEO_SANDBOX: "TRUE" } as unknown as NodeJS.ProcessEnv);
    expect(createDataforseoClient).toHaveBeenCalledWith(
      "user", "pass", undefined, undefined, "https://sandbox.dataforseo.com/v3"
    );
  });

  it("only goes live on the explicit opt-out DATAFORSEO_SANDBOX=false", async () => {
    const { createDataforseoClient } = await import("@3eo/integrations");
    vi.mocked(createDataforseoClient).mockClear();
    buildClients({ ...baseEnv, DATAFORSEO_SANDBOX: "false" } as unknown as NodeJS.ProcessEnv);
    expect(createDataforseoClient).toHaveBeenCalledWith("user", "pass");
  });
});

describe("buildClients: AI capture for ai-citation-tracking", () => {
  const dfs = { DATAFORSEO_LOGIN: "user", DATAFORSEO_PASSWORD: "pass" };

  it("is available from DataForSEO alone (ChatGPT, Claude, Perplexity) but cannot serve browser-only platforms", () => {
    const clients = buildClients(dfs as unknown as NodeJS.ProcessEnv);
    expect(clients.aiCapture).toBeDefined();
    expect(clients.aiCapture!.supports("chatgpt")).toBe(true);
    expect(clients.aiCapture!.supports("grok")).toBe(false);
  });

  it("serves browser-only platforms once a browser capture URL is set", () => {
    const clients = buildClients({ ...dfs, CDP_CAPTURE_URL: "http://localhost:9222" } as unknown as NodeJS.ProcessEnv);
    expect(clients.aiCapture!.supports("grok")).toBe(true);
  });

  it("is absent, not half-configured, when neither source exists", () => {
    expect(buildClients({} as unknown as NodeJS.ProcessEnv).aiCapture).toBeUndefined();
  });
});
