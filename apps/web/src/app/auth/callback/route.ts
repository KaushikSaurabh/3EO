import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { linkAuthUser } from "@/lib/auth-data";
import { createSupabase, getClaims } from "@/lib/supabase/server";
import { safeNext, siteUrl } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

// Magic-link landing: exchange the one-time code for a session, then bind the Supabase identity
// to the registered user. Anyone whose email is not registered is signed straight back out.
export async function GET(request: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, siteUrl()));
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return to("/login?error=link_invalid");

  const supabase = await createSupabase();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return to("/login?error=link_invalid");

  const claims = await getClaims();
  // Ask the auth server (not the token) whether this email was actually confirmed, and that it is
  // the same address the verified token carries.
  const { data: authUser } = await supabase.auth.getUser();
  const emailConfirmed = !!authUser.user?.email_confirmed_at && authUser.user.email?.toLowerCase() === claims?.email.toLowerCase() && authUser.user.id === claims?.sub;
  const user = claims ? await linkAuthUser(db, { ...claims, emailConfirmed }) : null;
  if (!user) {
    await supabase.auth.signOut();
    return to("/login?error=not_registered");
  }
  return to(safeNext(request.nextUrl.searchParams.get("next")));
}
