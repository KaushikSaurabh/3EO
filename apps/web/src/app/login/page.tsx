import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getClaims } from "@/lib/supabase/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { requestSignInLink } from "./actions";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  not_configured: "Sign-in is not configured on this server, so nobody can sign in yet.",
  invalid_email: "Enter a valid email address.",
  send_failed: "The sign-in email could not be sent. Wait a minute and try again.",
  link_invalid: "That sign-in link is invalid or has expired. Request a new one.",
  not_registered: "This email is not registered for 3EO. Ask an owner to add you.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const error = first(query.error);
  const sent = first(query.sent) === "1";

  if (await getCurrentUser(db)) redirect("/");
  // Signed in with Supabase but not a registered user: say so, and offer sign-out.
  const strangerEmail = supabaseConfig() ? (await getClaims())?.email : undefined;

  return <div>
    <h1 style={{ fontSize: 28, margin: "0 0 8px" }}>Sign in to 3EO</h1>
    {sent ? <section className="findings-empty">
      <h2>Check your email</h2>
      <p>If that address is registered, a sign-in link is on its way. Open it in this same browser.</p>
    </section> : <>
      <p className="finding-muted">Enter your work email and we will send you a one-time sign-in link. Access is by invitation.</p>
      {error && MESSAGES[error] ? <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>{MESSAGES[error]}</p> : null}
      {strangerEmail ? <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>{strangerEmail} is signed in but not registered for 3EO.</p> : null}
      <form action={requestSignInLink} className="findings-filters" style={{ marginTop: 16 }}>
        <label>Email<input name="email" type="email" required autoComplete="email" autoFocus maxLength={254} /></label>
        <button type="submit" className="findings-button">Send sign-in link</button>
      </form>
    </>}
    {strangerEmail ? <form action="/auth/signout" method="post" style={{ marginTop: 16 }}><button type="submit" className="findings-reset">Sign out {strangerEmail}</button></form> : null}
  </div>;
}
