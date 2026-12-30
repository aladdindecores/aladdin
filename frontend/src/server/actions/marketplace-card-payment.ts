"use server";

import { cookies, headers } from "next/headers";
import { userFacingEmail } from "@/lib/auth/craftsman-login-alias";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { getServerSupabase } from "@/lib/supabase/server";
import { linkOrigin } from "@/server/email/transactional";
import { cardDeps } from "@/server/payments/card-deps";
import { CARD_ATTEMPT_ID, startCardPayment, type CardStart } from "@/server/payments/card-payments";

/** Opens Kashier's page for one of the caller's waiting card orders. The browser navigates to the returned address. */
export async function startCardPaymentAction(orderId: string): Promise<CardStart> {
  if (!CARD_ATTEMPT_ID.test(orderId)) return { ok: false, code: "not_found" };
  const deps = cardDeps();
  const h = await headers();
  const origin = linkOrigin(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto") ?? "http");
  if (!deps || !origin) return { ok: false, code: "card_unavailable" };
  const supabase = await getServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, code: "auth_required" };
  return startCardPayment(deps, supabase, orderId, {
    origin,
    // a phone account's internal sign-in alias never leaves us
    email: userFacingEmail(data.user.email) ?? "no-reply@aladdindecore.com",
    locale: resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value) === "ar" ? "ar" : "en",
  });
}
