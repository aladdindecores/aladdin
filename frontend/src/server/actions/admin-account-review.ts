"use server";

import { revalidatePath } from "next/cache";
import { getServerSupabase } from "@/lib/supabase/server";
import type { FormState } from "@/server/actions/sales-forms";
import { mapOperationsError } from "@/server/actions/admin-operations-errors";

/**
 * Account approval and verification, as two separate Admin decisions. Nothing is decided here: each action
 * forwards the caller's JWT to ONE self-guarding RPC (permission, self-review rule, audit trail, owner
 * notification). Approval decides whether the account appears in the directory; verification is only the badge.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Subject = "user" | "organization";

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function parse(fd: FormData): { type: Subject; id: string; reason: string | null } | null {
  const type = text(fd, "subjectType");
  const id = text(fd, "subjectId");
  if ((type !== "user" && type !== "organization") || !UUID.test(id)) return null;
  return { type, id, reason: text(fd, "reason").slice(0, 500) || null };
}

function paths(type: Subject, id: string): string[] {
  return type === "user" ? ["/admin/users", `/admin/users/${id}`] : ["/admin/organizations", `/admin/organizations/${id}`];
}

/** `approved=true` approves the account, `approved=false` revokes the approval (the account leaves the directory). */
export async function setAccountApprovalAction(_p: FormState, fd: FormData): Promise<FormState> {
  const s = parse(fd);
  const approved = text(fd, "approved");
  if (!s || (approved !== "true" && approved !== "false")) return { ok: false, code: "states.genericRetry" };
  const on = approved === "true";
  const supabase = await getServerSupabase();
  const { error } =
    s.type === "user"
      ? await supabase.rpc("admin_account_approval_set", { p_user_id: s.id, p_approved: on, p_reason: s.reason ?? undefined })
      : await supabase.rpc("admin_organization_approval_set", { p_organization_id: s.id, p_approved: on, p_reason: s.reason ?? undefined });
  if (error) return { ok: false, code: mapOperationsError(error) };
  for (const p of paths(s.type, s.id)) revalidatePath(p);
  return { ok: true, code: on ? "admin.accountReview.doneApproved" : "admin.accountReview.doneApprovalRevoked" };
}

/** Takes the verified badge back. The account stays in the directory. */
export async function revokeVerificationAction(_p: FormState, fd: FormData): Promise<FormState> {
  const s = parse(fd);
  if (!s) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  const { error } =
    s.type === "user"
      ? await supabase.rpc("admin_verification_revoke", { p_user_id: s.id, p_reason: s.reason ?? undefined })
      : await supabase.rpc("admin_organization_verification_revoke", { p_organization_id: s.id, p_reason: s.reason ?? undefined });
  if (error) return { ok: false, code: mapOperationsError(error) };
  for (const p of paths(s.type, s.id)) revalidatePath(p);
  return { ok: true, code: "admin.accountReview.doneVerificationRevoked" };
}
