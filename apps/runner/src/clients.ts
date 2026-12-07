import fs from "node:fs";
import path from "node:path";
import { createGscClient, createGa4Client, createPsiClient, createCruxClient, createCrawlerClient, createLlmClient, createDataforseoClient, createLlmRouter, createElmoClient, cdpCapture, createAiCapture } from "@3eo/integrations";
import type { LlmRouterEntry } from "@3eo/integrations";
import type { StepContext, Logger } from "@3eo/tasks";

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

  // 4. LLM (multi-provider, multi-key router) - Tier B only, so zero
  // configured is expected and quiet until a tenant schedules a Tier B
  // task. Every configured key becomes one entry in a priority-ordered
  // router (createLlmRouter, packages/integrations/src/llm-router.ts) - a
  // provider-level failure (network/auth/5xx/429/503) falls through to the
  // next entry rather than failing the draft outright. A single configured
  // key skips the router wrapper entirely.
  //
  // Each *_API_KEY var accepts a comma-separated list of keys, not just one
  // - e.g. GROQ_API_KEY=key1,key2 gets you two router entries ("groq-1",
  // "groq-2") tried in order before falling through to the next provider.
  // This is what makes a single provider's own rate limit (e.g. Groq's
  // per-org TPM cap, hit 2026-09-25 when two same-tick Tier B/C tasks both
  // drew from the same key) survivable without waiting on a whole different
  // provider's fallback - a second key on the SAME provider is usually
  // cheaper/faster to get than provisioning a new provider entirely.
  //
  // LLM_PROVIDER_ORDER overrides the default priority (comma-separated,
  // e.g. "groq,anthropic") - default is quality-first (anthropic), then
  // cost/speed fallback (groq, openai, gemini, nvidia in that order).
  // LLM_ROUTER_POLICY=rotate round-robins across every configured entry per
  // call instead of always trying the same one first (default: fixed
  // priority order) - worth setting once multiple keys exist, since it
  // spreads consecutive same-tick calls across different keys/providers
  // instead of hammering the same primary key back to back. LLM_MODEL_
  // <PROVIDER> (e.g. LLM_MODEL_ANTHROPIC, LLM_MODEL_GROQ, LLM_MODEL_OPENAI,
  // LLM_MODEL_GEMINI, LLM_MODEL_NVIDIA) overrides that provider's model for
  // every key on it; unset uses createLlmClient's default.
  type LlmProviderName = "anthropic" | "groq" | "openai" | "gemini" | "nvidia";
  const llmProviderKeyEnvVar: Record<LlmProviderName, string | undefined> = {
    anthropic: env.ANTHROPIC_API_KEY,
    groq: env.GROQ_API_KEY,
    openai: env.OPENAI_API_KEY,
    gemini: env.GEMINI_API_KEY,
    nvidia: env.NVIDIA_API_KEY,
  };
  const llmProviderModel: Record<LlmProviderName, string | undefined> = {
    anthropic: env.LLM_MODEL_ANTHROPIC,
    groq: env.LLM_MODEL_GROQ,
    openai: env.LLM_MODEL_OPENAI,
    gemini: env.LLM_MODEL_GEMINI,
    nvidia: env.LLM_MODEL_NVIDIA,
  };
  const isLlmProviderName = (n: string): n is LlmProviderName => n in llmProviderKeyEnvVar;
  // `|| ` not `?? ` throughout this block: a .env template's own *_API_KEY=/
  // LLM_PROVIDER_ORDER= lines (present, just empty) reach here as "", not
  // undefined - `??` would silently disable the entire LLM router (every
  // provider skipped, "llm not configured" logged, blog-post-draft/
  // schema-generation permanently unable to run) even with real keys set.
  // Found by actually running blog-post-draft end to end (2026-09-12), not
  // review - see AGENTS.md's standing note on this class of bug.
  const providerOrder = (env.LLM_PROVIDER_ORDER || "anthropic,groq,openai,gemini,nvidia")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const llmEntries: LlmRouterEntry[] = [];
  for (const name of providerOrder) {
    if (!isLlmProviderName(name)) continue;
    const keys = (llmProviderKeyEnvVar[name] || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    keys.forEach((key, i) => {
      const entryName = keys.length > 1 ? `${name}-${i + 1}` : name;
      const client = createLlmClient(key, { provider: name, model: llmProviderModel[name] });
      llmEntries.push({ name: entryName, client });
    });
  }
  if (llmEntries.length > 0) {
    const policy = env.LLM_ROUTER_POLICY === "rotate" ? "rotate" : "fixed";
    clients.llm = llmEntries.length === 1 ? llmEntries[0].client : createLlmRouter(llmEntries, policy);
    ready.push(`llm(${llmEntries.map((e) => e.name).join("+")})`);
  } else {
    missing.push("llm not configured - set ANTHROPIC_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, and/or NVIDIA_API_KEY (comma-separate multiple keys per provider)");
  }

  // 5. DataForSEO (login + password, Basic auth) - Tier C only, so missing
  // is expected and quiet until a tenant schedules a task that needs it.
  // Fail-safe default: sandbox unless DATAFORSEO_SANDBOX is explicitly
  // "false". The inverse (only "true" means sandbox) was a real-money
  // footgun - an empty string, a typo ("TRUE"/"1"/"yes"), or the var simply
  // not being set all fell through to the live, billed API by default.
  const dataforseoLogin = env.DATAFORSEO_LOGIN;
  const dataforseoPassword = env.DATAFORSEO_PASSWORD;
  if (dataforseoLogin && dataforseoPassword) {
    const baseUrl = env.DATAFORSEO_SANDBOX === "false"
      ? undefined // explicit opt-out -> createDataforseoClient's own live default
      : "https://sandbox.dataforseo.com/v3";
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

  // 7b. AI-answer capture for ai-citation-tracking: DataForSEO LLM Responses (ChatGPT, Claude, Perplexity)
  // and/or the browser capture (Google AI Mode, Copilot, Grok). Present when EITHER source is configured;
  // the router fails loudly per platform that neither can serve. DataForSEO sandbox/live follows
  // DATAFORSEO_SANDBOX above (sandbox unless explicitly "false").
  if (clients.dataforseo || cdpCaptureUrl) {
    clients.aiCapture = createAiCapture({ dataforseo: clients.dataforseo, cdp: cdpCaptureUrl ? cdpCapture : undefined });
    ready.push(`aiCapture (${[clients.dataforseo ? "dataforseo" : "", cdpCaptureUrl ? "browser" : ""].filter(Boolean).join(" + ")})`);
  } else {
    missing.push("aiCapture not configured - needs DataForSEO and/or CDP_CAPTURE_URL");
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
