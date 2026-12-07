"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { getCurrentUser } from "@/lib/auth";
import { approveArtifact } from "@/lib/artifact-approval";
import { isArtifactId } from "@/lib/artifact-presentation";

export async function approveArtifactAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!isArtifactId(id)) redirect("/studio");
  // Server-side identity and role, never taken from the form. Signed out -> /login.
  const tenant = await fetchPilotTenant(db);
  const user = await getCurrentUser(db);
  if (!tenant || !user) redirect("/login");
  const result = await approveArtifact(db, { tenantId: tenant.id, artifactId: id, userId: user.id, role: tenant.role });
  revalidatePath(`/studio/${id}`);
  revalidatePath("/studio");
  redirect(`/studio/${id}?approval=${result}`);
}
