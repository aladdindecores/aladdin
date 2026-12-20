"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toE164 } from "@/lib/contact/phone";
import { validBusinessPhone } from "@/lib/onboarding/business-details";
import { getServerSupabase } from "@/lib/supabase/server";
import { mapCommerceError } from "@/server/actions/error-mapping";
import { loadBusinessAccount, type BusinessAccount } from "@/server/queries/business-account";

/**
 * The business profile page's writers. The organization and every value left untouched come from the server's own read,
 * never from the client; who may write is decided again by the database (org.manage).
 */
export type BusinessSaveState = { ok: boolean; code?: string };

const email = z.string().max(254).email();
const failed: BusinessSaveState = { ok: false, code: "states.genericRetry" };

export async function saveBusinessNameAction(names: { ar: string; en: string }): Promise<BusinessSaveState> {
  const account = await loadBusinessAccount();
  if (!account || account.nameLocked) return failed;
  const ar = names.ar.trim();
  const en = names.en.trim();
  if (!ar && !en) return { ok: false, code: "onboarding.error.businessNameRequired" };

  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("organization_name_set", { p_org_id: account.orgId, p_name_ar: ar, p_name_en: en });
  return finish(error);
}

export async function saveBusinessPhoneAction(value: string): Promise<BusinessSaveState> {
  const account = await loadBusinessAccount();
  if (!account) return failed;
  const phone = toE164(value);
  if (!phone || !validBusinessPhone(phone)) return { ok: false, code: "onboarding.error.mobileRequired" };
  return setContact(account, { phone });
}

export async function saveBusinessEmailAction(value: string): Promise<BusinessSaveState> {
  const account = await loadBusinessAccount();
  // The account's own e-mail is a sign-in matter, changed in security settings, never here.
  if (!account || account.emailIsAccount) return failed;
  const next = value.trim().toLowerCase();
  if (next && !email.safeParse(next).success) return { ok: false, code: "onboarding.error.contactInvalid" };
  return setContact(account, { email: next });
}

async function setContact(account: BusinessAccount, patch: { phone?: string; email?: string }): Promise<BusinessSaveState> {
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("organization_contact_set", {
    p_org_id: account.orgId,
    p_phone_e164: patch.phone ?? account.contactPhone ?? "",
    p_whatsapp_e164: account.contact.whatsapp ?? "",
    p_contact_email: patch.email ?? account.contact.email ?? "",
    p_show_phone: account.contact.showPhone,
    p_show_whatsapp: account.contact.showWhatsapp,
    p_show_email: account.contact.showEmail,
  });
  return finish(error);
}

function finish(error: Parameters<typeof mapCommerceError>[0] | null): BusinessSaveState {
  if (error) return { ok: false, code: mapCommerceError(error) };
  revalidatePath("/", "layout");
  return { ok: true };
}
