import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseConfig } from "./config";

// A new client on every request (never a module-level singleton): it is bound to this
// request's cookies.
export async function createSupabase() {
  const config = supabaseConfig();
  if (!config) throw new Error("Supabase sign-in is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).");
  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, which cannot set cookies. Safe to ignore:
          // the proxy refreshes the session on every request.
        }
      },
    },
  });
}

// Verifies the JWT signature on every call. Never use getSession() in server code:
// it trusts the cookie without re-validating it.
export async function getClaims(): Promise<{ sub: string; email: string } | null> {
  if (!supabaseConfig()) return null;
  const supabase = await createSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  return claims?.sub && typeof claims.email === "string" ? { sub: claims.sub, email: claims.email } : null;
}
