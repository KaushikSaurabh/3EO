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
