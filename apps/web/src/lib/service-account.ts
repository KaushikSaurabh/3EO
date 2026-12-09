import { readFileSync } from "node:fs";

// The Google account the checks read with. A client gives it read access to their Search Console and GA4
// properties; only its address is ever shown, never its key.
export function serviceAccountEmail(): string | null {
  const direct = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  if (direct) return direct;
  const path = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH?.trim();
  if (!path) return null;
  try {
    const email = (JSON.parse(readFileSync(path, "utf8")) as { client_email?: unknown }).client_email;
    return typeof email === "string" && email.includes("@") ? email : null;
  } catch { return null; }
}
