import type { Kysely } from "kysely";
import type { Database } from "@3eo/db/src/types.js";
import { withTenant } from "@3eo/db/src/client.js";
import type { OrgRole } from "./auth-data";

// Owners, admins and editors may approve; viewers may not (Johnny, 2026-12-07).
export const APPROVER_ROLES: readonly OrgRole[] = ["owner", "admin", "editor"];
export const canApprove = (role: OrgRole) => APPROVER_ROLES.includes(role);

export type ApprovalResult = "approved" | "forbidden" | "not_pending" | "not_found";

// The role check lives HERE, not only in the button: a crafted request from a viewer must fail too.
// One conditional UPDATE does the whole transition, so it is atomic: only a pending_review artifact
// can become approved (a lint_failed one never can), a double click or two reviewers racing approve it
// once, and the approver recorded is whoever's update actually won.
export async function approveArtifact(
  db: Kysely<Database>,
  input: { tenantId: string; artifactId: string; userId: string; role: OrgRole }
): Promise<ApprovalResult> {
  if (!canApprove(input.role)) return "forbidden";
  return withTenant(db, input.tenantId, async (trx) => {
    const done = await trx
      .updateTable("artifacts")
      .set({ status: "approved", approved_at: new Date(), approved_by: input.userId })
      .where("tenant_id", "=", input.tenantId)
      .where("id", "=", input.artifactId)
      .where("status", "=", "pending_review")
      .returning("id")
      .executeTakeFirst();
    if (done) return "approved";
    const exists = await trx.selectFrom("artifacts").select("id").where("tenant_id", "=", input.tenantId).where("id", "=", input.artifactId).executeTakeFirst();
    return exists ? "not_pending" : "not_found";
  });
}

export const APPROVAL_NOTICE: Record<ApprovalResult, { ok: boolean; text: string }> = {
  approved: { ok: true, text: "Approved. The approval is recorded under your name." },
  forbidden: { ok: false, text: "Your role cannot approve content." },
  not_pending: { ok: false, text: "This artifact can no longer be approved. It is already approved, or it failed the lint check." },
  not_found: { ok: false, text: "That artifact was not found." },
};
