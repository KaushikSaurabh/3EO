import fs from "node:fs";
import path from "node:path";
import { createGscClient, createGa4Client, createPsiClient, createCruxClient, createCrawlerClient, createLlmClient, createDataforseoClient } from "@3eo/integrations";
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

  // 4. LLM (Anthropic API key) - Tier B only, so missing is expected and
  // quiet (info, not warn) until a tenant actually schedules a Tier B task.
  const anthropicKey = env.ANTHROPIC_API_KEY;
  if (anthropicKey) {
    clients.llm = createLlmClient(anthropicKey);
    ready.push("llm");
  } else {
    missing.push("llm not configured - set ANTHROPIC_API_KEY");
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

  // 6. Summarize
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
