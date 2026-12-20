import "server-only";

import { cache } from "react";
import { userFacingEmail } from "@/lib/auth/craftsman-login-alias";
import { getServerSupabase } from "@/lib/supabase/server";
import { getCurrentUser } from "@/server/auth/session";
import { getOwnOrganizationContact } from "@/server/queries/contacts";
import { loadIdentityState } from "@/server/queries/organization-governance";
import { loadOrganizationImageUrl } from "@/server/queries/organization-image";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";

export type BusinessAccount = {
  orgId: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  logoUrl: string | null;
  contactPhone: string | null;
  /** The business number is also the owner's verified number. */
  phoneVerified: boolean;
  /** The account's e-mail, else the business contact e-mail. */
  email: string | null;
  emailIsAccount: boolean;
  /** A verified business renames through the identity change request only. */
  nameLocked: boolean;
  /** What `organization_contact_set` must be given back unchanged. */
  contact: { whatsapp: string | null; email: string | null; showPhone: boolean; showWhatsapp: boolean; showEmail: boolean };
};

const ARABIC = /[\u0621-\u064A]/;

/**
 * The one reader of a business account's identity: every account surface (profile, header, top bar) shows this.
 * Null unless the viewer manages the active organization; everyone else keeps their personal pages.
 */
export const loadBusinessAccount = cache(async function loadBusinessAccount(): Promise<BusinessAccount | null> {
  const { active } = await loadRequestWorkspaceContext();
  if (!active || !active.capabilities.includes("org.manage")) return null;

  const orgId = active.organizationId;
  const supabase = await getServerSupabase();
  const user = await getCurrentUser();
  const [{ data: org, error }, contact, logoUrl, identity, { data: profile }] = await Promise.all([
    supabase.from("organizations").select("name, name_ar, name_en, contact_phone, contact_email").eq("id", orgId).maybeSingle(),
    getOwnOrganizationContact(supabase, orgId),
    loadOrganizationImageUrl(supabase, orgId),
    loadIdentityState(orgId),
    supabase.from("profiles").select("phone_e164, phone_verified_at").eq("user_id", user?.id ?? "").maybeSingle(),
  ]);
  if (error) throw error;
  if (!org) return null;

  const untranslated = !org.name_ar && !org.name_en;
  const accountEmail = userFacingEmail(user?.email);
  const contactPhone = org.contact_phone ?? contact.phone_e164;

  return {
    orgId,
    name: org.name,
    nameAr: untranslated && ARABIC.test(org.name) ? org.name : org.name_ar,
    nameEn: untranslated && !ARABIC.test(org.name) ? org.name : org.name_en,
    logoUrl,
    contactPhone,
    phoneVerified: Boolean(contactPhone && profile?.phone_verified_at && profile.phone_e164 === contactPhone),
    email: accountEmail ?? org.contact_email,
    emailIsAccount: Boolean(accountEmail),
    nameLocked: identity?.locked ?? true,
    contact: {
      whatsapp: contact.whatsapp_e164,
      email: contact.contact_email ?? org.contact_email,
      showPhone: contact.show_phone,
      showWhatsapp: contact.show_whatsapp,
      showEmail: contact.show_email,
    },
  };
});
