"use server";

import { revalidatePath } from "next/cache";
import { accountErrorCode, addressIsValid, nameIsValid, referenceIsValid, type AccountError } from "@/features/marketplace/accounts/account-model";
import { isMarketplaceProofKey, MARKETPLACE_IMAGE_ALLOWED_TYPES } from "@/lib/storage/marketplace-images";
import type { UploadGrant } from "@/lib/storage/provider-types";
import { getServerSupabase } from "@/lib/supabase/server";
import { imageMaxBytes } from "@/server/media/limits";
import { authorizeMediaUpload, verifyPendingMedia } from "@/server/storage/media";

/**
 * The account between Aladdin and a showroom (ADR-0046, stage 5). Every call runs under the caller's OWN session: the database
 * checks who they are, computes the amount again and refuses one that changed.
 */
export type AccountResult<T = object> = ({ ok: true } & T) | { ok: false; code: AccountError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_PAGE = "/admin/marketplace/accounts";
const SELLER_PAGE = "/showroom/marketplace/account";

function finish(error: { code?: string; message?: string } | null, page: string): AccountResult {
  if (error) return { ok: false, code: accountErrorCode(error) };
  revalidatePath(page);
  return { ok: true };
}
const isAmount = (v: number, min: number) => typeof v === "number" && Number.isFinite(v) && v >= min;

/** `amount` is what the admin transferred (0 closes equal sums, without a reference). `key` makes a repeated click the same payout. */
export async function payShowroomAction(organizationId: string, amount: number, reference: string, key: string): Promise<AccountResult> {
  if (!UUID.test(organizationId) || !UUID.test(key) || !isAmount(amount, 0)) return { ok: false, code: "unexpected" };
  if (amount > 0 && !referenceIsValid(reference)) return { ok: false, code: "reference_required" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_payout", { p_organization_id: organizationId, p_amount: amount, p_reference: reference.trim(), p_key: key });
  return finish(error, ADMIN_PAGE);
}

/** `received`: the showroom's money is in Aladdin's account. Otherwise the showroom still owes it. */
export async function reviewDebtReceiptAction(settlementId: string, received: boolean): Promise<AccountResult> {
  if (!UUID.test(settlementId) || typeof received !== "boolean") return { ok: false, code: "unexpected" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_debt_review", { p_settlement_id: settlementId, p_received: received });
  return finish(error, ADMIN_PAGE);
}

export async function savePayoutAccountAction(organizationId: string, address: string, name: string): Promise<AccountResult> {
  if (!UUID.test(organizationId)) return { ok: false, code: "unexpected" };
  if (!addressIsValid(address)) return { ok: false, code: "instapay_address_required" };
  if (!nameIsValid(name)) return { ok: false, code: "instapay_name_required" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("marketplace_seller_payout_account_save", { p_organization_id: organizationId, p_address: address.trim(), p_name: name.trim() });
  return finish(error, SELLER_PAGE);
}

export async function requestDebtReceiptUploadAction(
  organizationId: string,
  contentType: string,
  expectedBytes: number,
): Promise<AccountResult<{ proofId: string; objectKey: string; grant: UploadGrant }>> {
  if (!UUID.test(organizationId)) return { ok: false, code: "unexpected" };
  if (!(MARKETPLACE_IMAGE_ALLOWED_TYPES as readonly string[]).includes(contentType)) return { ok: false, code: "image_type_invalid" };
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || expectedBytes > (await imageMaxBytes("marketplace"))) return { ok: false, code: "file_too_large" };
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("marketplace_seller_debt_receipt_request_upload", { p_organization_id: organizationId, p_content_type: contentType });
  if (error) return { ok: false, code: accountErrorCode(error) };
  const ticket = data as { proof_id: string; object_key: string } | null;
  if (!ticket || !isMarketplaceProofKey(ticket.object_key)) return { ok: false, code: "unexpected" };
  try {
    return { ok: true, proofId: ticket.proof_id, objectKey: ticket.object_key, grant: await authorizeMediaUpload(supabase, "marketplace", ticket.object_key, expectedBytes) };
  } catch {
    return { ok: false, code: "upload_failed" };
  }
}

/** `amount` is what the page asked the showroom to transfer. */
export async function confirmDebtReceiptAction(proofId: string, objectKey: string, amount: number): Promise<AccountResult> {
  if (!UUID.test(proofId) || !isMarketplaceProofKey(objectKey) || !objectKey.includes(`/${proofId}.`) || !isAmount(amount, 0.01)) return { ok: false, code: "unexpected" };
  const supabase = await getServerSupabase();
  try {
    await verifyPendingMedia(supabase, "marketplace", objectKey);
  } catch {
    return { ok: false, code: "upload_failed" };
  }
  const { error } = await supabase.rpc("marketplace_seller_debt_receipt_confirm", { p_proof_id: proofId, p_amount: amount });
  return finish(error, SELLER_PAGE);
}
