import { NextResponse } from "next/server";
import { createSupabase } from "@/lib/supabase/server";
import { siteUrl, supabaseConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export async function POST() {
  if (supabaseConfig()) {
    const supabase = await createSupabase();
    await supabase.auth.signOut();
  }
  // 303 so the browser follows with GET /login, not a re-POST.
  return NextResponse.redirect(new URL("/login", siteUrl()), 303);
}
