"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSupabase } from "@/lib/supabase/server";
import * as commerce from "@/server/actions/commerce";
import { cairoToday } from "@/features/commerce/constants";
import { parseTerms } from "@/features/commerce/quotation-terms";
import { mapCommerceError, isStaleVersion } from "@/server/actions/error-mapping";
import { moduleBase } from "@/lib/workspace/module-base";

/**
 * Server Actions the commerce forms bind to. They translate FormData → the typed
 * server-only commerce helpers (which forward the caller JWT to the RPCs). No
 * authorization decision is made here — the database decides and we map its
 * outcome to a translation KEY. Errors are never swallowed.
 */

export type FormState = {
  ok: boolean;
  code?: string;
  fieldErrors?: Record<string, string>;
};


function str(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}
function num(fd: FormData, key: string): number | undefined {
  const v = str(fd, key);
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
function optionalPatch(fd: FormData, key: string): { value?: string; clear?: boolean } {
  if (!fd.has(key)) return {};
  const raw = fd.get(key);
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  return trimmed === "" ? { clear: true } : { value: trimmed };
}

// ===========================================================================
// RFQ
// ===========================================================================
/** Quantities are stored with two decimals; anything smaller would be stored as zero. */
const MIN_QUANTITY = 0.01;

export async function createRfqAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const requesterOrgId = str(fd, "requesterOrgId");
  const supplierOrgId = str(fd, "supplierOrgId");
  const title = str(fd, "title");
  const firstProductId = str(fd, "productId");
  const firstQty = num(fd, "quantity");
  if (!requesterOrgId || !supplierOrgId) return { ok: false, code: "states.genericRetry" };
  // Everything is checked before the first write: a refused line must not leave an empty request behind.
  const requiredDate = str(fd, "requiredDate");
  const fieldErrors: Record<string, string> = {};
  if (!title) fieldErrors.title = "commerce.validation.titleRequired";
  if (firstProductId && !(firstQty && firstQty >= MIN_QUANTITY)) fieldErrors.quantity = "commerce.validation.quantityPositive";
  if (requiredDate && requiredDate < cairoToday()) fieldErrors.requiredDate = "commerce.validation.requiredDatePast";
  if (!title || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  const supabase = await getServerSupabase();
  let rfqId: string;
  try {
    rfqId = await commerce.createRfq(supabase, {
      requesterOrgId,
      supplierOrgId,
      title,
      note: str(fd, "note"),
      requiredDate,
      branchId: str(fd, "branchId"),
    });
    // Seed the first line when the RFQ was started from a catalog product.
    if (firstProductId && firstQty) {
      await commerce.addRfqItem(supabase, { rfqId, productId: firstProductId, quantity: firstQty });
    }
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/rfqs`);
  redirect(`${b2b}/rfqs/${rfqId}?created=1`);
}

export async function addRfqItemAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const rfqId = str(fd, "rfqId");
  const productId = str(fd, "productId");
  const quantity = num(fd, "quantity");
  if (!rfqId) return { ok: false, code: "states.genericRetry" };
  if (!productId) return { ok: false, fieldErrors: { productId: "commerce.validation.productRequired" } };
  if (!quantity || quantity < MIN_QUANTITY)
    return { ok: false, fieldErrors: { quantity: "commerce.validation.quantityPositive" } };

  const supabase = await getServerSupabase();
  try {
    await commerce.addRfqItem(supabase, { rfqId, productId, quantity, note: str(fd, "note") });
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/rfqs/${rfqId}`);
  return { ok: true, code: "commerce.flash.itemAdded" };
}

export async function removeRfqItemAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const itemId = str(fd, "itemId");
  const rfqId = str(fd, "rfqId");
  if (!itemId || !rfqId) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await commerce.removeRfqItem(supabase, itemId);
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/rfqs/${rfqId}`);
  return { ok: true };
}

export async function submitRfqAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const rfqId = str(fd, "rfqId");
  const version = num(fd, "expectedVersion");
  if (!rfqId || version === undefined) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await commerce.submitRfq(supabase, rfqId, version);
  } catch (e) {
    if (isStaleVersion(e)) return { ok: false, code: "commerce.errors.conflict" };
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/rfqs/${rfqId}`);
  revalidatePath(`${b2b}/rfqs`);
  return { ok: true, code: "commerce.flash.rfqSubmitted" };
}

export async function cancelRfqAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const rfqId = str(fd, "rfqId");
  if (!rfqId) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await commerce.cancelRfq(supabase, rfqId);
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/rfqs/${rfqId}`);
  revalidatePath(`${b2b}/rfqs`);
  return { ok: true, code: "commerce.flash.rfqCancelled" };
}

// ===========================================================================
// Quotation
// ===========================================================================
export async function createQuotationAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const rfqId = str(fd, "rfqId");
  if (!rfqId) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  let quotationId: string;
  try {
    quotationId = await commerce.createQuotation(supabase, {
      rfqId,
      note: str(fd, "note"),
      validityDate: str(fd, "validityDate"),
    });
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/quotations`);
  redirect(`${b2b}/quotations/${quotationId}?created=1`);
}

/**
 * The draft quotation form: saves the cover and every `price_<itemId>`, and with `intent=send` submits it in the same
 * press. Sending always goes through the save, so the buyer receives exactly the prices on the supplier's screen.
 */
export async function saveQuotationDraftAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const quotationId = str(fd, "quotationId");
  const version = num(fd, "expectedVersion");
  const sending = fd.get("intent") === "send";
  if (!quotationId || version === undefined) return { ok: false, code: "states.genericRetry" };

  // Every price is checked before anything is written.
  const prices: { itemId: string; price: number }[] = [];
  const fieldErrors: Record<string, string> = {};
  for (const [key, raw] of fd.entries()) {
    if (!key.startsWith("price_")) continue;
    const price = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
    if (!Number.isFinite(price) || price < 0 || (sending && price === 0)) fieldErrors[key] = "commerce.validation.pricePositive";
    else prices.push({ itemId: key.slice("price_".length), price });
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, code: sending ? "commerce.errors.quotationNeedsPrices" : "commerce.validation.pricePositive", fieldErrors };
  }
  // Saving replaces all the terms, so a form without that section must not clear them.
  const parsed = fd.has("taxMode") ? parseTerms(fd) : null;
  if (parsed && Object.keys(parsed.fieldErrors).length > 0) {
    return { ok: false, code: "commerce.errors.termsInvalid", fieldErrors: parsed.fieldErrors };
  }

  // The form turns the browser's own checks off, so a typed past date reaches this point. The database refuses it too.
  const validity = optionalPatch(fd, "validityDate");
  if (sending && validity.value !== undefined && validity.value < cairoToday()) {
    return { ok: false, code: "commerce.errors.validityPassed" };
  }

  const supabase = await getServerSupabase();
  let result: FormState;
  try {
    const note = optionalPatch(fd, "note");
    // The cover goes first: it carries the version check, so a stale screen changes no price.
    let saved = await commerce.updateQuotation(supabase, quotationId, version, {
      note: note.value,
      clearNote: note.clear,
      validityDate: validity.value,
      clearValidity: validity.clear,
    });
    if (parsed) saved = await commerce.setQuotationTerms(supabase, quotationId, saved, parsed.terms);
    for (const { itemId, price } of prices) await commerce.setQuotationItemPrice(supabase, itemId, price);
    if (sending) await commerce.submitQuotation(supabase, quotationId, saved);
    result = { ok: true, code: sending ? "commerce.flash.quotationSubmitted" : "commerce.flash.pricesSaved" };
  } catch (e) {
    result = { ok: false, code: isStaleVersion(e) ? "commerce.errors.conflict" : mapCommerceError(e) };
  }
  // Also after a failure: the draft may have been saved before the send was refused, and the form needs its new version.
  // A conflict keeps the old page, so that the person reloads and sees what changed.
  if (result.code !== "commerce.errors.conflict") {
    revalidatePath(`${b2b}/quotations/${quotationId}`);
    revalidatePath(`${b2b}/quotations`);
  }
  return result;
}

/** The supplier takes back a sent quotation, as long as the buyer has not decided. */
export async function withdrawQuotationAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const quotationId = str(fd, "quotationId");
  const version = num(fd, "expectedVersion");
  if (!quotationId || version === undefined) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await commerce.withdrawQuotation(supabase, quotationId, version);
  } catch (e) {
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/quotations/${quotationId}`);
  revalidatePath(`${b2b}/quotations`);
  return { ok: true, code: "commerce.flash.quotationWithdrawn" };
}

export async function decideQuotationAction(_p: FormState, fd: FormData): Promise<FormState> {
  const b2b = await moduleBase();
  const quotationId = str(fd, "quotationId");
  const version = num(fd, "expectedVersion");
  const accept = str(fd, "accept") === "true";
  if (!quotationId || version === undefined) return { ok: false, code: "states.genericRetry" };
  const supabase = await getServerSupabase();
  try {
    await commerce.decideQuotation(supabase, quotationId, accept, version);
  } catch (e) {
    if (isStaleVersion(e)) return { ok: false, code: "commerce.errors.conflict" };
    return { ok: false, code: mapCommerceError(e) };
  }
  revalidatePath(`${b2b}/quotations/${quotationId}`);
  revalidatePath(`${b2b}/quotations`);
  return { ok: true, code: accept ? "commerce.flash.accepted" : "commerce.flash.rejected" };
}
