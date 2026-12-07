"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { parseSetupForm, saveBrandSetup } from "@/lib/brand-setup";

export async function saveBrandSetupAction(formData: FormData) {
  // Brand and role come from the server-side session, never from the form.
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const result = await saveBrandSetup(db, { tenantId: tenant.id, role: tenant.role, value: parseSetupForm(formData) });
  revalidatePath("/settings/brand");
  const query = result.status === "invalid" ? `setup=invalid&reason=${encodeURIComponent(result.error.slice(0, 200))}` : `setup=${result.status}`;
  redirect(`/settings/brand?${query}`);
}
