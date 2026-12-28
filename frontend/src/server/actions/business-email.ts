"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { getServerSupabase } from "@/lib/supabase/server";
import { getBusinessEmailAdminClient } from "@/lib/supabase/admin-server";
import { resolveLocale, LOCALE_COOKIE } from "@/lib/i18n/config";
import { allModulePaths } from "@/lib/workspace/showroom-routes";
import { linkOrigin, sendTransactionalEmail } from "@/server/email/transactional";
import { sha256Bytes } from "@/server/identity/contact-email";
import { confirmBusinessEmailLink, sendBusinessEmailLink, type ConfirmLinkResult, type SendLinkResult } from "@/server/identity/business-email";

/** Business e-mail confirmation. The user id comes ONLY from the request's session; the address comes only from the database. */
async function sessionUserId(): Promise<string | null> {
  const { data } = await (await getServerSupabase()).auth.getUser();
  return data.user?.id ?? null;
}

function revalidateSettings() {
  for (const path of allModulePaths("/settings")) revalidatePath(path);
}

export async function sendBusinessEmailLinkAction(orgId: string): Promise<SendLinkResult> {
  try {
    const userId = await sessionUserId();
    if (!userId) return { status: "forbidden" };
    const h = await headers();
    const result = await sendBusinessEmailLink(
      { service: getBusinessEmailAdminClient(), send: sendTransactionalEmail, randomBytes: () => globalThis.crypto.getRandomValues(new Uint8Array(32)), sha256: sha256Bytes },
      {
        userId,
        orgId,
        origin: linkOrigin(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto") ?? "http"),
        locale: resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value),
      },
    );
    if (result.status === "confirmed") revalidateSettings();
    return result;
  } catch {
    console.error("business email: start aborted unexpectedly");
    return { status: "unavailable" };
  }
}

/** The explicit press on `/settings/business-email/confirm`: opening the link never confirms. */
export async function confirmBusinessEmailAction(token: string): Promise<ConfirmLinkResult> {
  try {
    const userId = await sessionUserId();
    if (!userId) return "invalid";
    const result = await confirmBusinessEmailLink({ service: getBusinessEmailAdminClient(), sha256: sha256Bytes }, userId, token);
    if (result === "confirmed") revalidateSettings();
    return result;
  } catch {
    console.error("business email: confirmation aborted unexpectedly");
    return "unavailable";
  }
}
