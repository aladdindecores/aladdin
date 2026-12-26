"use server";

import { revalidatePath } from "next/cache";
import { deliveryPricesSchema, type Size, type Speed, type Zone } from "@/lib/marketplace/delivery-prices";
import { getServerSupabase } from "@/lib/supabase/server";

export type DeliveryResult = { ok: boolean; code: string };

const M = "marketplaceDelivery";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (name: string): DeliveryResult => ({ ok: false, code: `${M}.errors.${name}` });

function failure(error: { code?: string; message?: string }, reasonCode: "reason" | "note"): DeliveryResult {
  const message = error.message ?? "";
  return refuse(
    /your own organization/.test(message) ? "own"
    : error.code === "42501" ? "forbidden"
    : /stale settings/.test(message) ? "stale"
    : /mp:stale_review/.test(message) ? "staleReview"
    : /a reason of/.test(message) ? reasonCode
    : /no changes/.test(message) ? "unchanged"
    : /invalid delivery prices/.test(message) ? "invalid"
    : "unavailable",
  );
}

/** Saves the whole price list as the next version. The database checks the permission, the values and the version again. */
export async function saveDeliveryPricesAction(prices: unknown, version: number, reason: string): Promise<DeliveryResult> {
  const parsed = deliveryPricesSchema.safeParse(prices);
  if (!parsed.success) return refuse("invalid");
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_delivery_prices_save", { p_settings: parsed.data, p_expected_version: version, p_reason: reason });
  if (error) return failure(error, "reason");
  revalidatePath("/admin/marketplace/delivery", "layout");
  return { ok: true, code: `${M}.saved` };
}

/** Lets a showroom deliver its own orders, or refuses. A refusal needs a note: the showroom reads it. */
export async function reviewSelfDeliveryAction(organizationId: string, approve: boolean, note: string): Promise<DeliveryResult> {
  if (!UUID.test(organizationId)) return refuse("unavailable");
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_self_delivery_review", { p_organization_id: organizationId, p_approve: approve, p_note: note.trim() || undefined });
  if (error) return failure(error, "note");
  revalidatePath("/admin/marketplace/delivery/showrooms");
  return { ok: true, code: `${M}.showrooms.done.${approve ? "approved" : "refused"}` };
}

/** One showroom price, at the revision the admin saw. */
export async function reviewZonePriceAction(
  price: { organizationId: string; zone: Zone; size: Size; speed: Speed; revision: number },
  action: "approve" | "ask_change",
  note: string,
): Promise<DeliveryResult> {
  if (!UUID.test(price.organizationId)) return refuse("unavailable");
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_zone_price_review", {
    p_organization_id: price.organizationId,
    p_zone: price.zone,
    p_size: price.size,
    p_speed: price.speed,
    p_revision: price.revision,
    p_action: action,
    p_note: note.trim() || undefined,
  });
  if (error) return failure(error, "note");
  revalidatePath("/admin/marketplace/delivery/showrooms");
  return { ok: true, code: `${M}.showrooms.done.${action === "approve" ? "price" : "asked"}` };
}
