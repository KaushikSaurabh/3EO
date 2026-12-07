"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { getCurrentUser } from "@/lib/auth";
import { fetchTopicSuggestions, requestArticle } from "@/lib/article-requests";

export async function requestArticleAction(formData: FormData) {
  const raw = String(formData.get("topic") ?? "");
  // Brand, person and role come from the server-side session, never from the form.
  const tenant = await fetchPilotTenant(db);
  const user = await getCurrentUser(db);
  if (!tenant || !user) redirect("/login");

  // "suggested" is decided here, not trusted from the form: it is true only if the topic is one the app offers.
  const normalised = raw.replace(/\s+/g, " ").trim().toLowerCase();
  const suggestions = await fetchTopicSuggestions(db, tenant.id);
  const source = suggestions.some((s) => s.topic.toLowerCase() === normalised) ? "suggested" : "custom";

  const result = await requestArticle(db, { tenantId: tenant.id, userId: user.id, role: tenant.role, topic: raw, source });
  revalidatePath("/studio/articles");
  // Only a fixed code goes in the URL; the page maps it to a fixed message.
  redirect(`/studio/articles?notice=${result.status === "invalid" ? result.code : result.status}`);
}
