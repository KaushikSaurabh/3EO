import fs from "node:fs";
import path from "node:path";
import { createGscClient, createGa4Client, createPsiClient, createCruxClient, createCrawlerClient, createLlmClient, createDataforseoClient, createLlmRouter, createElmoClient, cdpCapture } from "@3eo/integrations";
import type { LlmRouterEntry } from "@3eo/integrations";
import type { StepContext, Logger, LlmClient } from "@3eo/tasks";

export function buildClients(env = process.env, logger?: Logger): StepContext["clients"] {
  const clients: StepContext["clients"] = {};
  const ready: string[] = [];
  const missing: string[] = [];

  // 1. Crawler (Unconditional)
  clients.crawler = createCrawlerClient();
  ready.push("crawler");

  // 2. GSC & GA4 (Service Account JSON)
  const saPath = env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH;
  let saParsed: { client_email: string; private_key: string } | null = null;
  let saError: string | null = null;

  if (saPath) {
    try {
      const fullPath = path.resolve(process.cwd(), saPath);
      if (fs.existsSync(fullPath)) {
        const fileContent = fs.readFileSync(fullPath, "utf-8");
        const parsed = JSON.parse(fileContent);
        if (parsed.client_email && parsed.private_key) {
          saParsed = {
            client_email: parsed.client_email,
            private_key: parsed.private_key,
          };
        } else {
          saError = "Missing client_email or private_key in JSON file";
        }
      } else {
        saError = `File not found at path: ${saPath}`;
      }
    } catch (err) {
      saError = `Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`;
    }
  } else {
    saError = "GOOGLE_SERVICE_ACCOUNT_JSON_PATH not set";
  }

  if (saParsed) {
    clients.gsc = createGscClient(saParsed);
    clients.ga4 = createGa4Client(saParsed);
    ready.push("gsc", "ga4");
  } else {
    missing.push("gsc/ga4 not configured - set GOOGLE_SERVICE_ACCOUNT_JSON_PATH");
    if (logger && saPath) {
      logger.warn(`Failed to configure Google clients: ${saError}`);
    } else if (logger) {
      logger.info(`Google clients missing: ${saError}`);
    } else if (saPath) {
      console.warn(`[WARN] Failed to configure Google clients: ${saError}`);
    }
  }

  // 3. PSI & CrUX (API Key)
  const psiKey = env.PSI_API_KEY;
  if (psiKey) {
    clients.psi = createPsiClient(psiKey);
    clients.crux = createCruxClient(psiKey);
    ready.push("psi", "crux");
  } else {
    missing.push("psi/crux not configured - set PSI_API_KEY");
  }

  // 4. LLM (multi-provider router) - Tier B only, so zero configured is
  // expected and quiet until a tenant schedules a Tier B task. Every
  // detected provider becomes one entry in a priority-ordered router
  // (createLlmRouter, packages/integrations/src/llm-router.ts) - a
  // provider-level failure (network/auth/5xx) on the primary falls through
  // to the next rather than failing the draft outright. A single
  // configured provider skips the router wrapper entirely.
  //
  // LLM_PROVIDER_ORDER overrides the default priority (comma-separated,
  // e.g. "groq,anthropic") - default is quality-first (anthropic), then
  // cost/speed fallback (groq, openai, gemini in that order). LLM_ROUTER_
  // POLICY=rotate round-robins across configured providers per call
  // instead of always trying the same one first (default: fixed priority
  // order). LLM_MODEL_<PROVIDER> (e.g. LLM_MODEL_ANTHROPIC, LLM_MODEL_GROQ,
  // LLM_MODEL_OPENAI, LLM_MODEL_GEMINI) overrides that provider's model;
  // unset uses createLlmClient's default.
  const llmProviderBuilders: Record<string, () => LlmClient | undefined> = {
    anthropic: () => {
      const key = env.ANTHROPIC_API_KEY;
      return key ? createLlmClient(key, { provider: "anthropic", model: env.LLM_MODEL_ANTHROPIC }) : undefined;
    },
    groq: () => {
      const key = env.GROQ_API_KEY;
      return key ? createLlmClient(key, { provider: "groq", model: env.LLM_MODEL_GROQ }) : undefined;
    },
    openai: () => {
      const key = env.OPENAI_API_KEY;
      return key ? createLlmClient(key, { provider: "openai", model: env.LLM_MODEL_OPENAI }) : undefined;
    },
    gemini: () => {
      const key = env.GEMINI_API_KEY;
      return key ? createLlmClient(key, { provider: "gemini", model: env.LLM_MODEL_GEMINI }) : undefined;
    },
  };
  // `|| ` not `?? `: a .env template's own LLM_PROVIDER_ORDER= line (present,
  // just empty) reaches here as "", not undefined - `??` would silently
  // disable the entire LLM router (every provider skipped, "llm not
  // configured" logged, blog-post-draft/schema-generation permanently
  // unable to run) even with real GROQ_API_KEY/GEMINI_API_KEY set. Found by
  // actually running blog-post-draft end to end (2026-09-12), not review.
  const providerOrder = (env.LLM_PROVIDER_ORDER || "anthropic,groq,openai,gemini")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const llmEntries: LlmRouterEntry[] = [];
  for (const name of providerOrder) {
    const client = llmProviderBuilders[name]?.();
    if (client) llmEntries.push({ name, client });
  }
  if (llmEntries.length > 0) {
    const policy = env.LLM_ROUTER_POLICY === "rotate" ? "rotate" : "fixed";
    clients.llm = llmEntries.length === 1 ? llmEntries[0].client : createLlmRouter(llmEntries, policy);
    ready.push(`llm(${llmEntries.map((e) => e.name).join("+")})`);
  } else {
    missing.push("llm not configured - set ANTHROPIC_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, and/or GEMINI_API_KEY");
  }

  // 5. DataForSEO (login + password, Basic auth) - Tier C only, so missing
  // is expected and quiet until a tenant schedules a task that needs it.
  // DATAFORSEO_SANDBOX=true points at DataForSEO's real sandbox host
  // (same creds, same response shape, free, dummy data) instead of the
  // live API - for exercising the client against a real endpoint before
  // spending real credits.
  const dataforseoLogin = env.DATAFORSEO_LOGIN;
  const dataforseoPassword = env.DATAFORSEO_PASSWORD;
  if (dataforseoLogin && dataforseoPassword) {
    const baseUrl = env.DATAFORSEO_SANDBOX === "true"
      ? "https://sandbox.dataforseo.com/v3"
      : undefined; // undefined -> createDataforseoClient's own live default
    clients.dataforseo = baseUrl
      ? createDataforseoClient(dataforseoLogin, dataforseoPassword, undefined, undefined, baseUrl)
      : createDataforseoClient(dataforseoLogin, dataforseoPassword);
    ready.push("dataforseo");
  } else {
    missing.push("dataforseo not configured - set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD");
  }

  // 6. Elmo (Bearer API key) - Tier C only, so missing is expected and
  // quiet until a tenant schedules ai-citation-tracking. ELMO_BASE_URL
  // must include the /api/v1 prefix (e.g. "https://elmo.example.com/api/v1")
  // - createElmoClient appends /brands/... directly onto it, it does not
  // add /api/v1 itself.
  const elmoApiKey = env.ELMO_API_KEY;
  const elmoBaseUrl = env.ELMO_BASE_URL;
  if (elmoApiKey && elmoBaseUrl) {
    clients.elmo = createElmoClient({ apiKey: elmoApiKey, baseUrl: elmoBaseUrl });
    ready.push("elmo");
  } else {
    missing.push("elmo not configured - set ELMO_API_KEY and ELMO_BASE_URL");
  }

  // 7. CDP Capture (no API key needed, just URL)
  const cdpCaptureUrl = env.CDP_CAPTURE_URL;
  if (cdpCaptureUrl) {
    clients.cdpCapture = cdpCapture;
    ready.push("cdpCapture");
  } else {
    missing.push("cdpCapture not configured - set CDP_CAPTURE_URL");
  }

  // 8. Summarize
  const readyStr = ready.join(", ");
  const missingStr = missing.length > 0 ? ` (${missing.join(", ")})` : "";
  const summaryMsg = `clients ready: ${readyStr}${missingStr}`;

  if (logger) {
    logger.info(summaryMsg);
  } else {
    console.log(`[CLIENTS] ${summaryMsg}`);
  }

  return clients;
}
