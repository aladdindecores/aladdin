import "server-only";

import { privilegedStorageClient } from "@/server/storage/media";

/**
 * The showroom's WhatsApp number and the product's code for the product page's message button
 * (`marketplace_public_product_contact`, service role only: it answers for a product that is public right now and gives
 * nothing for a draft or a withdrawn product). Null when the showroom has no WhatsApp number or the read fails; the page then
 * simply has no WhatsApp button.
 */
export type ProductContact = { whatsapp: string; code: string | null };

export async function loadProductContact(slug: string): Promise<ProductContact | null> {
  try {
    const { data, error } = await privilegedStorageClient().rpc("marketplace_public_product_contact", { p_slug: slug });
    const row = Array.isArray(data) ? (data[0] as { whatsapp_e164?: string | null; public_code?: string | null } | undefined) : undefined;
    const digits = (row?.whatsapp_e164 ?? "").replace(/\D/g, "");
    if (error || !/^[1-9]\d{6,14}$/.test(digits)) return null;
    return { whatsapp: digits, code: row?.public_code ?? null };
  } catch {
    return null;
  }
}
