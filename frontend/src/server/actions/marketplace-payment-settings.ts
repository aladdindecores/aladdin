"use server";

import { revalidatePath } from "next/cache";
import { paymentSettingsSchema } from "@/lib/marketplace/payment-settings";
import { getServerSupabase } from "@/lib/supabase/server";

export type PaymentSettingsResult = { ok: boolean; code: string };

function failure(error: { code?: string; message?: string }): PaymentSettingsResult {
  const message = error.message ?? "";
  const code =
    error.code === "42501" ? "forbidden"
    : /stale settings/.test(message) ? "stale"
    : /a reason of/.test(message) ? "reason"
    : /no changes/.test(message) ? "unchanged"
    : /invalid payment settings/.test(message) ? "invalid"
    : "unavailable";
  return { ok: false, code: `marketplacePayments.errors.${code}` };
}

/** Saves the whole document as the next version. The database checks the permission, the values and the version again. */
export async function savePaymentSettingsAction(settings: unknown, version: number, reason: string): Promise<PaymentSettingsResult> {
  const parsed = paymentSettingsSchema.safeParse(settings);
  if (!parsed.success) return { ok: false, code: "marketplacePayments.errors.invalid" };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("admin_marketplace_payment_settings_save", {
    p_settings: parsed.data,
    p_expected_version: version,
    p_reason: reason,
  });
  if (error) return failure(error);
  revalidatePath("/admin/marketplace/payments");
  return { ok: true, code: "marketplacePayments.saved" };
}
