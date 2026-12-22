"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ISSUE_FIELD, businessAddressDraftSchema } from "@/features/marketplace/addresses/address-model";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { validateBusinessLocation } from "@/lib/location/business-location";
import { getServerSupabase } from "@/lib/supabase/server";
import { moduleBase } from "@/lib/workspace/module-base";

type Supabase = Awaited<ReturnType<typeof getServerSupabase>>;
import type { AddressActionResult } from "./marketplace-addresses";

/**
 * Business address writes: the one address of each branch. Every write is one RPC that
 * re-checks membership, capability and the one-per-kind rules in the database; this file validates the shape and turns the answer
 * into a message key. No address value is echoed or logged.
 */

/** The card is on Settings and on the account's own addresses page. */
async function revalidateAddresses(): Promise<void> {
  revalidatePath("/settings");
  revalidatePath(`${await moduleBase()}/addresses`);
}

const ERROR_PREFIX = "buyerAddresses.error.";

function codeFor(error: { code?: string } | null): string {
  switch (error?.code) {
    case "42501": return `${ERROR_PREFIX}auth`;
    case "54000": return `${ERROR_PREFIX}limit`;
    case "22023": return `${ERROR_PREFIX}invalid`;
    default: return `${ERROR_PREFIX}failed`;
  }
}

const uuid = z.string().uuid();

/**
 * The address names the branch's governorate and city, so the branch's location (what a verification request is reviewed on) follows
 * it through the same RPC the location dialog uses: the person never enters the place twice. Best effort - the address is already
 * saved, and the location stays editable from the branch card if this cannot be applied.
 */
async function followLocation(supabase: Supabase, branchId: string, governorate: string, area: string): Promise<void> {
  const checked = validateBusinessLocation({ governorate, city: area }, { complete: true });
  if (!checked.ok) return;
  await supabase.rpc("branch_location_set", {
    p_branch_id: branchId,
    p_governorate: checked.value.governorate ?? "",
    p_city: checked.value.city ?? "",
    p_city_custom: checked.value.cityCustomName ?? "",
  });
}
/**
 * The branch's text address written out from the structured one. An active showroom must keep a text address on its main
 * branch (`showroom_live_address_guard`), and any update of that row is refused while it has none.
 */
function textAddress(a: z.output<typeof businessAddressDraftSchema>): string {
  const city = CITIES_BY_GOVERNORATE[a.governorate_key]?.find((c) => c.value === a.area_key)?.ar ?? a.area_key;
  const governorate = GOVERNORATE_OPTIONS.find((g) => g.value === a.governorate_key)?.ar ?? a.governorate_key;
  return [a.street, a.building, a.floor, a.apartment, a.landmark, city, governorate].filter(Boolean).join(", ");
}

const branchNames = z.object({ nameAr: z.string().trim().max(120), nameEn: z.string().trim().max(120) }).refine((n) => n.nameAr.length > 0 || n.nameEn.length > 0, "name_required");

/** Saves (creates or updates) the one address of a branch (the main branch included). */
export async function saveBusinessAddressAction(orgId: string, branchId: string, draft: unknown): Promise<AddressActionResult> {
  if (!uuid.safeParse(orgId).success || !uuid.safeParse(branchId).success) return { ok: false, code: `${ERROR_PREFIX}invalid` };
  const parsed = businessAddressDraftSchema.safeParse(draft);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, code: `${ERROR_PREFIX}invalid`, field: ISSUE_FIELD[issue?.message ?? ""] ?? "characters" };
  }
  const supabase = await getServerSupabase();
  const { data, error } = await supabase.rpc("business_address_save", { p_org: orgId, p_branch: branchId, p_address: parsed.data });
  if (error || !data) return { ok: false, code: codeFor(error) };
  await followLocation(supabase, branchId, parsed.data.governorate_key, parsed.data.area_key);
  await revalidateAddresses();
  return { ok: true };
}

export async function deleteBusinessAddressAction(orgId: string, id: string): Promise<AddressActionResult> {
  if (!uuid.safeParse(orgId).success || !uuid.safeParse(id).success) return { ok: false, code: `${ERROR_PREFIX}invalid` };
  const supabase = await getServerSupabase();
  const { error } = await supabase.rpc("business_address_delete", { p_org: orgId, p_id: id });
  if (error) return { ok: false, code: codeFor(error) };
  await revalidateAddresses();
  return { ok: true };
}

/**
 * Creates a branch together with its address in one step (the "Add branch" form): the branch is created first, then its address is
 * saved for the new branch. The address is validated before anything is created, so a mistake in it never leaves a branch behind.
 */
export async function createBranchWithAddressAction(orgId: string, names: { nameAr: string; nameEn: string }, draft: unknown): Promise<AddressActionResult> {
  if (!uuid.safeParse(orgId).success) return { ok: false, code: `${ERROR_PREFIX}invalid` };
  const n = branchNames.safeParse(names);
  if (!n.success) return { ok: false, code: `${ERROR_PREFIX}invalid`, field: "branchName" };
  const parsed = businessAddressDraftSchema.safeParse(draft);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, code: `${ERROR_PREFIX}invalid`, field: ISSUE_FIELD[issue?.message ?? ""] ?? "characters" };
  }
  const supabase = await getServerSupabase();
  const created = await supabase.rpc("branch_create", {
    p_org_id: orgId,
    p_name: n.data.nameEn || n.data.nameAr,
    p_name_ar: n.data.nameAr || undefined,
    p_name_en: n.data.nameEn || undefined,
  });
  if (created.error || typeof created.data !== "string") return { ok: false, code: codeFor(created.error) };
  const { error } = await supabase.rpc("business_address_save", { p_org: orgId, p_branch: created.data, p_address: parsed.data });
  if (!error) await followLocation(supabase, created.data, parsed.data.governorate_key, parsed.data.area_key);
  await revalidateAddresses();
  if (error) return { ok: false, code: codeFor(error) };
  return { ok: true };
}

/** Edits a branch from its card: the Arabic and English names, then its address (which also moves the branch's location). */
export async function saveBranchWithAddressAction(orgId: string, branchId: string, names: { nameAr: string; nameEn: string }, draft: unknown): Promise<AddressActionResult> {
  if (!uuid.safeParse(orgId).success || !uuid.safeParse(branchId).success) return { ok: false, code: `${ERROR_PREFIX}invalid` };
  const n = branchNames.safeParse(names);
  if (!n.success) return { ok: false, code: `${ERROR_PREFIX}invalid`, field: "branchName" };
  const parsed = businessAddressDraftSchema.safeParse(draft);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, code: `${ERROR_PREFIX}invalid`, field: ISSUE_FIELD[issue?.message ?? ""] ?? "characters" };
  }
  const supabase = await getServerSupabase();
  // A stored text address and the timezone are kept as they are: branch_update_i18n turns an empty value into NULL, and the
  // showroom live-address guard and the verification request still read them until those move to business_addresses. A branch
  // with no text address gets one from the structured address.
  const current = await supabase.from("branches").select("address_ar, address_en, timezone").eq("id", branchId).maybeSingle();
  if (current.error || !current.data) return { ok: false, code: codeFor(current.error) };
  const stored = current.data.address_ar?.trim() || current.data.address_en?.trim();
  const renamed = await supabase.rpc("branch_update_i18n", {
    p_branch_id: branchId,
    p_name_ar: n.data.nameAr,
    p_name_en: n.data.nameEn,
    p_address_ar: stored ? (current.data.address_ar ?? "") : textAddress(parsed.data),
    p_address_en: current.data.address_en ?? "",
    p_timezone: current.data.timezone ?? "",
  });
  if (renamed.error) return { ok: false, code: codeFor(renamed.error) };
  const { error } = await supabase.rpc("business_address_save", { p_org: orgId, p_branch: branchId, p_address: parsed.data });
  if (!error) await followLocation(supabase, branchId, parsed.data.governorate_key, parsed.data.area_key);
  await revalidateAddresses();
  if (error) return { ok: false, code: codeFor(error) };
  return { ok: true };
}
