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
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith("/login") || value.startsWith("/auth")) return "/";
  return value;
}
