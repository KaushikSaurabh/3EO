"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { addMember, changeMember, removeMember, type PeopleResult } from "@/lib/people-admin";

// Who is acting, their brand and their role come from the server-side session, never from the form.
async function actor() {
  const tenant = await fetchPilotTenant(db);
  const user = await getCurrentUser(db);
  if (!tenant || !user) redirect("/login");
  return { tenantId: tenant.id, userId: user.id, role: tenant.role };
}

// Only a fixed code goes in the URL; the page maps it to a fixed message.
function done(result: PeopleResult): never {
  revalidatePath("/settings/people");
  redirect(`/settings/people?people=${result}`);
}

const text = (form: FormData, key: string) => String(form.get(key) ?? "");
const brands = (form: FormData) => form.getAll("brand").map(String);

export async function addMemberAction(form: FormData) {
  done(await addMember(db, { ...(await actor()), email: text(form, "email"), name: text(form, "name"), newRole: text(form, "role"), brandIds: brands(form) }));
}

export async function changeMemberAction(form: FormData) {
  const who = await actor();
  const memberId = text(form, "member");
  done(form.get("intent") === "remove"
    ? await removeMember(db, { ...who, memberId })
    : await changeMember(db, { ...who, memberId, newRole: text(form, "role"), brandIds: brands(form) }));
}
