import "server-only";
import type { SavedAddress } from "@/features/marketplace/addresses/address-model";
import { getServerSupabase } from "@/lib/supabase/server";

/** The address of one branch, in the shape the address cards already show. */
export type BusinessAddress = SavedAddress & { branchId: string };

/**
 * Every branch address of one organization, read under the caller's own RLS (members of the organization only). A failed read is an
 * empty list: the settings page still opens and the person can add an address.
 */
export async function loadBusinessAddresses(orgId: string): Promise<BusinessAddress[]> {
  const supabase = await getServerSupabase();
  const [{ data, error }, confirmed] = await Promise.all([
    supabase
      .from("business_addresses")
      .select("id, branch_id, kind, nickname, governorate_key, area_key, district, street, building, floor, apartment, landmark, latitude, longitude, location_source, recipient_first_name, recipient_last_name, recipient_phone_e164, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true }),
    supabase.rpc("organization_confirmed_phones", { p_org_id: orgId }),
  ]);
  if (error || !data) return [];
  const confirmedNumbers = new Set((confirmed.data as string[] | null) ?? []);
  return data.map((r) => ({
    id: r.id,
    branchId: r.branch_id,
    kind: r.kind as SavedAddress["kind"],
    nickname: r.nickname,
    governorate_key: r.governorate_key,
    area_key: r.area_key,
    district: r.district,
    street: r.street,
    building: r.building,
    floor: r.floor,
    apartment: r.apartment,
    landmark: r.landmark,
    latitude: r.latitude,
    longitude: r.longitude,
    location_source: r.location_source as SavedAddress["location_source"],
    recipient_first_name: r.recipient_first_name ?? "",
    recipient_last_name: r.recipient_last_name ?? "",
    recipient_phone_e164: r.recipient_phone_e164 ?? "",
    recipient_phone_verified: Boolean(r.recipient_phone_e164 && confirmedNumbers.has(r.recipient_phone_e164)),
    is_default: false,
    created_at: r.created_at,
  }));
}
