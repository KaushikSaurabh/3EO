import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";
import { contentSecurityPolicy, newNonce } from "@/lib/csp";

export async function proxy(request: NextRequest) {
  // A fresh code for every request. Next reads the policy from the request to stamp that code on its own
  // script tags; the browser reads it from the response and refuses any script without it.
  const policy = contentSecurityPolicy(newNonce(), { connect: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV !== "production" });
  request.headers.set("Content-Security-Policy", policy);
  const response = await updateSession(request);
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  // Everything except static assets. /login and /auth/* are allowed through unauthenticated inside updateSession.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
