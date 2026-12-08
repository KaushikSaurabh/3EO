"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { normalizeDomain, parseSetupForm, saveBrandSetup } from "@/lib/brand-setup";
import { decideSourceSuggestion } from "@/lib/source-suggestions";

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
