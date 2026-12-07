// Public values only (URL + publishable key are safe to ship to browsers by design).
// When either is missing, sign-in is "not configured" and the app fails CLOSED:
// everything redirects to /login, which explains why. It never falls back to open.
export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3100").replace(/\/+$/, "");
}

// Where to send the browser after sign-in. Relative paths only: an absolute or
// protocol-relative target would turn the callback into an open redirect.
export function safeNext(value: string | null | undefined): string {
  // Control characters and backslashes are rejected up front: the URL parser silently strips
  // tab/CR/LF, so "/\t/evil.com" passes a naive prefix check yet resolves to "//evil.com".
  if (!value || /[\u0000-\u001f\u007f\\]/.test(value) || !value.startsWith("/") || value.startsWith("//")) return "/";
  // Then trust only what the parser itself says: it must stay on the same origin.
  const BASE = "http://same-origin.invalid";
  let url: URL;
  try { url = new URL(value, BASE); } catch { return "/"; }
  if (url.origin !== BASE) return "/";
  const path = url.pathname + url.search;
  // Dot-segment normalization can CREATE a leading "//" ("/.//x" and "/a/..//x" both become "//x"),
  // which the callback would resolve as a protocol-relative URL to another site. Check the output too.
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  if (path.startsWith("/login") || path.startsWith("/auth")) return "/";
  return path;
}
