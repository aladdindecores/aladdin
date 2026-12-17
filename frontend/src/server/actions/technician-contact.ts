"use server";

import { z } from "zod";
import { getPageContext } from "@/server/queries/page-context";
import { getCraftsmanContact } from "@/server/queries/contacts";
import { whatsappShareUrl } from "@/lib/contact/whatsapp";

export type TechnicianContactResult = { ok: true; url: string } | { ok: false; reason: "unavailable" | "failed" };

/**
 * "Contact now" on the Technicians page: the WhatsApp number a professional chose to show to businesses, as a wa.me link.
 * The number is read on demand through the viewer's ACTIVE workspace (`craftsman_contact` refuses a workspace the caller is
 * not in and returns nothing for a professional who kept WhatsApp hidden), so it is never sent to the page up front.
 */
export async function technicianWhatsappAction(profileId: string, message: string): Promise<TechnicianContactResult> {
  if (!z.string().uuid().safeParse(profileId).success) return { ok: false, reason: "failed" };
  try {
    const ctx = await getPageContext();
    if (!ctx) return { ok: false, reason: "failed" };
    const contact = await getCraftsmanContact(ctx.supabase, ctx.org.organizationId, profileId);
    if (!contact?.whatsapp) return { ok: false, reason: "unavailable" };
    return { ok: true, url: whatsappShareUrl({ phone: contact.whatsapp, message: message.slice(0, 500) }) };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
