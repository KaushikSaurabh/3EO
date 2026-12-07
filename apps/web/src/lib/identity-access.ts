// The app has no sign-in yet. The Organization and People pages print member and invitee
// emails, so they stay OFF until authentication exists and the caller's membership can be
// checked. Opt in only for local, trusted use: IDENTITY_PAGES_ENABLED=true.
// Off means the query is never run, not just hidden.
export function identityPagesEnabled(): boolean {
  return process.env.IDENTITY_PAGES_ENABLED === "true";
}

export const IDENTITY_PAGES_NOTICE = "Member and organization details stay hidden until sign-in is set up, so they are never shown to someone who has not been verified as a member.";
