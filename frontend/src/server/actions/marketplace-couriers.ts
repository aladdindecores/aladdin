"use server";

import { revalidatePath } from "next/cache";
import { COURIER_STEPS, courierErrorCode, type CourierError, type CourierStep } from "@/features/marketplace/courier/courier-model";
import { cleanCode, CODE_LENGTH } from "@/features/marketplace/orders/order-model";
import { toE164 } from "@/lib/contact/phone";
import { getServerSupabase } from "@/lib/supabase/server";

/**
 * What couriers and the admins who send them record (ADR-0046, stage 4). Each call runs under the caller's OWN session: the database
 * checks the permission, that the trip belongs to the courier, the code and the state of the order.
 */
export type CourierResult = { ok: true } | { ok: false; code: CourierError };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COURIER = "/courier";
const ADMIN = "/admin/marketplace/couriers";
const refuse = (code: CourierError): CourierResult => ({ ok: false, code });

function finish(page: string, error: { code?: string; message?: string } | null): CourierResult {
  if (error) return refuse(courierErrorCode(error));
  revalidatePath(page);
  return { ok: true };
}

/** One step of the courier's own trip; `delivered` needs the buyer's code. */
export async function courierStepAction(tripId: string, step: CourierStep, code?: string): Promise<CourierResult> {
  if (!UUID.test(tripId) || !COURIER_STEPS.includes(step)) return refuse("unexpected");
  const digits = cleanCode(String(code ?? ""));
  if (step === "delivered" && digits.length !== CODE_LENGTH) return refuse("code_wrong");
  const { data, error } = await (await getServerSupabase()).rpc("marketplace_courier_step", {
    p_job_id: tripId,
    p_step: step,
    ...(step === "delivered" ? { p_code: digits } : {}),
  });
  // a wrong code comes back as an answer, so that the database keeps its count of the tries
  const answer = data as { ok: boolean; code?: string } | null;
  if (!error && answer && !answer.ok) return refuse(answer.code === "code_blocked" ? "code_blocked" : "code_wrong");
  return finish(COURIER, error);
}

/** The courier says all the cash on them was given to the team. It stays recorded on them until an admin confirms. */
export async function courierCashHandedAction(): Promise<CourierResult> {
  const { error } = await (await getServerSupabase()).rpc("marketplace_courier_cash_handed");
  return finish(COURIER, error);
}

/** Gives a ready order or an approved return to a courier, or moves an open trip to another one. */
export async function assignTripAction(orderId: string, returnId: string | null, courierId: string): Promise<CourierResult> {
  if (!UUID.test(orderId) || !UUID.test(courierId) || (returnId !== null && !UUID.test(returnId))) return refuse("unexpected");
  const { error } = await (await getServerSupabase()).rpc("admin_marketplace_trip_assign", { p_order_id: orderId, p_return_id: returnId, p_courier: courierId });
  return finish(ADMIN, error);
}

export async function saveCourierAction(courierId: string, name: string, phone: string, active: boolean): Promise<CourierResult> {
  const e164 = phone.trim() ? toE164(phone) : null;
  if (!UUID.test(courierId) || name.trim().length < 2 || typeof active !== "boolean" || (phone.trim() && !e164)) return refuse("invalid_payload");
  const { error } = await (await getServerSupabase()).rpc("admin_marketplace_courier_set", { p_user_id: courierId, p_name: name.trim(), p_phone: e164, p_active: active });
  return finish(ADMIN, error);
}

export async function reviewCashAction(handoverId: string, received: boolean): Promise<CourierResult> {
  if (!UUID.test(handoverId) || typeof received !== "boolean") return refuse("unexpected");
  const { error } = await (await getServerSupabase()).rpc("admin_marketplace_cash_review", { p_handover_id: handoverId, p_received: received });
  return finish(ADMIN, error);
}

/** The admin never sees the new code: the buyer finds it on the order page. */
export async function newOrderCodeAction(orderId: string): Promise<CourierResult> {
  if (!UUID.test(orderId)) return refuse("unexpected");
  const { error } = await (await getServerSupabase()).rpc("admin_marketplace_order_code_new", { p_order_id: orderId });
  return finish(ADMIN, error);
}
