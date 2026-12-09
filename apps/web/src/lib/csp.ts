// The script policy sent with every page. Only this app's own scripts run: each response carries a one-time
// code (nonce) that Next stamps on its script tags, so a script injected into a page has no code and is refused.

/** `connect` is the sign-in service's address; `dev` loosens only what the development server itself needs. */
export function contentSecurityPolicy(nonce: string, options: { connect?: string | null; dev?: boolean } = {}): string {
  let service = "";
  try { service = options.connect ? new URL(options.connect).origin : ""; } catch { service = ""; }
  const directives = [
    "default-src 'self'",
    // 'strict-dynamic' lets a script that carries the nonce load the app's other script files, and nothing else.
    // The development server evaluates code to refresh pages as files change; production never does.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${options.dev ? " 'unsafe-eval'" : ""}`,
    // Components set sizes and colours through style attributes, which a nonce cannot cover.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${service ? ` ${service}` : ""}${options.dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

export function newNonce(): string {
  return btoa(crypto.randomUUID());
}
