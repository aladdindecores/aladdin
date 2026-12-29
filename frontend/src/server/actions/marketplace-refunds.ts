"use server";

import { revalidatePath } from "next/cache";
import { referenceIsValid } from "@/features/admin/marketplace/receipts-model";
import { REASON_LIMITS, refundErrorCode, type Bearer, type RefundError } from "@/features/admin/marketplace/refunds-model";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * Money Aladdin sends back for returned and refused orders (ADR-0046, stage 6). Each call runs under the admin's OWN session; the
 * database checks the permission, computes every amount, and refuses an exception once the money is sent.
 */
export type RefundResult = { ok: true } | { ok: false; code: RefundError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function finish(error: { code?: string; message?: string } | null): RefundResult {
  if (error) return { ok: false, code: refundErrorCode(error) };
  revalidatePath("/admin/marketplace/refunds");
  return { ok: true };
}

/** `reference`: the number of the transfer to the buyer. null only closes a refund with nothing left to send. */
export async function sendRefundAction(refundId: string, reference: string | null): Promise<RefundResult> {
  if (!UUID.test(refundId)) return { ok: false, code: "unexpected" };
  if (reference !== null && !referenceIsValid(reference)) return { ok: false, code: "reference_required" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_refund_send", { p_refund_id: refundId, ...(reference === null ? {} : { p_reference: reference.trim() }) });
  return finish(error);
}

/** For this order only: refund everything and/or another side carries the shipping. `bearer` null = as the settings say. */
export async function refundExceptionAction(refundId: string, full: boolean, bearer: Bearer | null, reason: string): Promise<RefundResult> {
  if (!UUID.test(refundId) || typeof full !== "boolean" || (bearer !== null && bearer !== "seller" && bearer !== "aladdin")) return { ok: false, code: "unexpected" };
  const why = reason.trim();
  if (why.length < REASON_LIMITS.min || why.length > REASON_LIMITS.max) return { ok: false, code: "reason_required" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_refund_exception", { p_refund_id: refundId, p_full: full, p_bearer: bearer as string, p_reason: why });
  return finish(error);
}
