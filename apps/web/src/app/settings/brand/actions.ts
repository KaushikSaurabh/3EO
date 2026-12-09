"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { normalizeDomain, parseSetupForm, saveBrandSetup } from "@/lib/brand-setup";
import { decideSourceSuggestion } from "@/lib/source-suggestions";
import { saveConnections, setPaused, startChecks, type SetupResult } from "@/lib/brand-admin";
import type { OrgRole } from "@/lib/auth-data";

export async function saveBrandSetupAction(formData: FormData) {
  // Brand and role come from the server-side session, never from the form.
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const result = await saveBrandSetup(db, { tenantId: tenant.id, role: tenant.role, value: parseSetupForm(formData) });
  revalidatePath("/settings/brand");
  // Only a fixed code goes in the URL; the page maps it to a fixed message.
  const query = result.status === "invalid" ? `setup=invalid&code=${result.code}` : `setup=${result.status}`;
  redirect(`/settings/brand?${query}`);
}

export async function decideSourceAction(formData: FormData) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const decision = formData.get("decision") === "yes" ? "yes" : "no";
  const result = await decideSourceSuggestion(db, { tenantId: tenant.id, role: tenant.role, domain: normalizeDomain(String(formData.get("domain") ?? "")), decision });
  revalidatePath("/settings/brand");
  redirect(`/settings/brand?sources=${result}`);
}

// The three actions below share one shape: the brand and role come from the session, the outcome goes back as a fixed code.
async function manage(run: (who: { tenantId: string; role: OrgRole }) => Promise<SetupResult>) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const result = await run({ tenantId: tenant.id, role: tenant.role });
  revalidatePath("/", "layout");
  redirect(`/settings/brand?brand=${result}`);
}

export async function saveConnectionsAction(form: FormData) {
  const field = (name: string) => String(form.get(name) ?? "");
  await manage((who) => saveConnections(db, { ...who, site: field("site"), sitemap: field("sitemap"), searchConsole: field("searchConsole"), ga4: field("ga4") }));
}

export async function startChecksAction() {
  await manage((who) => startChecks(db, who));
}

export async function pauseBrandAction(form: FormData) {
  await manage((who) => setPaused(db, { ...who, paused: form.get("paused") === "yes" }));
}
