"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { BRAND_COOKIE, fetchBrandChoices, fetchPilotTenant } from "@/lib/tenant-data";
import { createBrand, deleteBrand } from "@/lib/brand-admin";

// The brand and role come from the server-side session, never from the form.
export async function createBrandAction(form: FormData) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const { result } = await createBrand(db, { tenantId: tenant.id, role: tenant.role, name: String(form.get("name") ?? ""), site: String(form.get("site") ?? "") });
  revalidatePath("/settings/organization");
  // Only a fixed code goes in the URL; the page maps it to a fixed message.
  redirect(`/settings/organization?brand=${result}`);
}

// The brand to delete is named by the form, so the rules decide whether it may go: it must be in the caller's
// organization, not the one being viewed, and never have run.
export async function deleteBrandAction(form: FormData) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) redirect("/login");
  const result = await deleteBrand(db, { tenantId: tenant.id, role: tenant.role, brandId: String(form.get("brand") ?? "") });
  revalidatePath("/", "layout");
  redirect(`/settings/organization?brand=${result}`);
}

// Remembers the brand to show. Only an id from the person's own list of brands is ever stored.
export async function switchBrandAction(form: FormData) {
  const { brands } = await fetchBrandChoices(db);
  const wanted = brands.find((brand) => brand.id === String(form.get("brand") ?? ""));
  if (wanted) (await cookies()).set(BRAND_COOKIE, wanted.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  redirect("/");
}
