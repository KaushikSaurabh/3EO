import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "./config";

const PUBLIC_PREFIXES = ["/login", "/auth"];
const isPublic = (pathname: string) => PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

// First line of defence only: refreshes the session cookie and sends visitors without a
// valid session to /login. Real authorization happens again on the server for every page
// (fetchPilotTenant), because a proxy alone must never be the only gate.
export async function updateSession(request: NextRequest) {
  const config = supabaseConfig();
  const toLogin = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  };

  if (!config) return isPublic(request.nextUrl.pathname) ? NextResponse.next({ request }) : toLogin();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Nothing may run between createServerClient and getClaims (it refreshes the session).
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims && !isPublic(request.nextUrl.pathname)) return toLogin();
  return response;
}
