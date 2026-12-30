"use server";

import { revalidatePath } from "next/cache";
import { REFUNDS_PAGE, receiptErrorCode, referenceIsValid, type ReceiptError } from "@/features/admin/marketplace/receipts-model";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * What an admin decides about money sent to Aladdin (ADR-0046). Each call runs under the admin's OWN session; the database checks
 * the permission, that the receipt is still the latest one, and the state of the order.
 */
export type ReceiptResult = { ok: true } | { ok: false; code: ReceiptError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = "/admin/marketplace/receipts";

function finish(error: { code?: string; message?: string } | null): ReceiptResult {
  if (error) return { ok: false, code: receiptErrorCode(error) };
  revalidatePath(PAGE);
  revalidatePath(REFUNDS_PAGE);
  return { ok: true };
}

/** `received`: the money is in Aladdin's account. Otherwise the buyer is asked for a new receipt. */
export async function reviewReceiptAction(orderId: string, proofId: string, received: boolean): Promise<ReceiptResult> {
  if (!UUID.test(orderId) || !UUID.test(proofId) || typeof received !== "boolean") return { ok: false, code: "unexpected" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_receipt_review", { p_order_id: orderId, p_proof_id: proofId, p_received: received });
  return finish(error);
}

/** `reference`: the transfer that sent the money back. null: no money ever came from the buyer. */
export async function refundOrderAction(orderId: string, reference: string | null): Promise<ReceiptResult> {
  if (!UUID.test(orderId)) return { ok: false, code: "unexpected" };
  if (reference !== null && !referenceIsValid(reference)) return { ok: false, code: "reference_required" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_order_refund", {
    p_order_id: orderId,
    p_sent: reference !== null,
    ...(reference === null ? {} : { p_reference: reference.trim() }),
  });
  return finish(error);
}
