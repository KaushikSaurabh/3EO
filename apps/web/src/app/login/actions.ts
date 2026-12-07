"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { userExistsByEmail } from "@/lib/auth-data";
import { createSupabase } from "@/lib/supabase/server";
import { siteUrl, supabaseConfig } from "@/lib/supabase/config";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Sends a magic link, but only when the address belongs to a registered user. The response is
// identical either way ("check your email"), so this form cannot be used to discover who has
// an account or to make Supabase email arbitrary addresses.
export async function requestSignInLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (!supabaseConfig()) redirect("/login?error=not_configured");
  if (!EMAIL.test(email)) redirect("/login?error=invalid_email");

  let failed = false;
  if (await userExistsByEmail(db, email)) {
    const supabase = await createSupabase();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true, emailRedirectTo: `${siteUrl()}/auth/callback` },
    });
    failed = !!error;
  }
  // redirect() throws, so it stays outside any try/catch.
  redirect(failed ? "/login?error=send_failed" : "/login?sent=1");
}
