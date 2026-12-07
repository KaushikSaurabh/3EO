"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { getCurrentUser } from "@/lib/auth";
import { cancelArticleRequest, fetchTopicSuggestions, requestArticle, retryArticleRequest } from "@/lib/article-requests";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cancel / retry: the brand and role come from the session; the request id from the form is only a pointer and is
// matched against THIS brand's requests (row-level security plus an explicit tenant filter).
async function change(formData: FormData, op: typeof cancelArticleRequest | typeof retryArticleRequest) {
  const tenant = await fetchPilotTenant(db);
  const user = await getCurrentUser(db);
  if (!tenant || !user) redirect("/login");
  const requestId = String(formData.get("requestId") ?? "");
  const result = UUID.test(requestId) ? await op(db, { tenantId: tenant.id, role: tenant.role, requestId }) : { status: "not_found" as const };
  revalidatePath("/studio/articles");
  redirect(`/studio/articles?notice=${result.status}`);
}

export async function cancelArticleAction(formData: FormData) {
  return change(formData, cancelArticleRequest);
}

export async function retryArticleAction(formData: FormData) {
  return change(formData, retryArticleRequest);
}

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
