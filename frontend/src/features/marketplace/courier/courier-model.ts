import { addressLine } from "@/features/marketplace/orders/order-model";
import { areaName, governorateName } from "@/features/marketplace/seller/place-label";
import type { Locale } from "@/lib/i18n/locales";

/** The trips of couriers (ADR-0046, stage 4): the shapes of `marketplace_courier_board` and `admin_marketplace_couriers`. */
export type TripState = "assigned" | "picked_up" | "bringing_back";

export type Trip = {
  kind: "delivery" | "return";
  order_id: string;
  return_id: string | null;
  order_number: string;
  showroom: { name: string; phone: string | null; address_ar: string | null; address_en: string | null; governorate_key: string | null; area_key: string | null };
  buyer: {
    name: string;
    phone: string | null;
    governorate_key: string | null;
    area_key: string | null;
    address_text: string | null;
    address_snapshot: Record<string, unknown> | null;
    latitude: number | null;
    longitude: number | null;
    note: string | null;
  };
  collect_egp: number;
  /** Visits where nobody answered. */
  attempts: number;
  next_attempt_on: string | null;
  items: { name_ar: string; name_en: string; quantity: number }[] | null;
};

export type CourierTrip = Trip & { id: string; state: TripState };
export type CourierBoard = {
  /** Today in Cairo, as the database sees it. */
  today: string;
  cash_egp: number;
  handed: { amount_egp: number; at: string } | null;
  trips: CourierTrip[];
};

export const COURIER_STEPS = ["picked_up", "delivered", "no_answer", "refused", "brought_back"] as const;
export type CourierStep = (typeof COURIER_STEPS)[number];

export const COURIER_ERRORS = [
  "code_wrong", "code_blocked", "attempt_too_early", "courier_unavailable", "nothing_to_hand", "own_cash",
  "invalid_transition", "invalid_payload", "not_found", "not_permitted", "unexpected",
] as const;
export type CourierError = (typeof COURIER_ERRORS)[number];

export function courierErrorCode(error: { code?: string; message?: string }): CourierError {
  const code = /mp:([a-z_]+)/.exec(error.message ?? "")?.[1];
  return COURIER_ERRORS.find((known) => known === code) ?? (error.code === "42501" ? "not_permitted" : "unexpected");
}

/** What the courier does next on a trip; the key of its title. */
export function tripTask(trip: Pick<CourierTrip, "kind" | "state">): "collectOrder" | "deliver" | "bringBack" | "collectReturn" | "returnBack" {
  if (trip.kind === "return") return trip.state === "assigned" ? "collectReturn" : "returnBack";
  return trip.state === "assigned" ? "collectOrder" : trip.state === "picked_up" ? "deliver" : "bringBack";
}

const place = (governorate: string | null, area: string | null, locale: Locale): string[] =>
  governorate ? [governorateName(governorate, locale), area ? areaName(governorate, area, locale) : ""] : [];
const line = (parts: (string | null)[], locale: Locale) => parts.filter(Boolean).join(locale === "ar" ? "، " : ", ");

export const showroomAddress = ({ showroom: s }: Pick<Trip, "showroom">, locale: Locale): string =>
  line([...place(s.governorate_key, s.area_key, locale), locale === "ar" ? s.address_ar || s.address_en : s.address_en || s.address_ar], locale);
export const buyerAddress = ({ buyer: b }: Pick<Trip, "buyer">, locale: Locale): string =>
  line([...place(b.governorate_key, b.area_key, locale), addressLine(b.address_snapshot, b.address_text, locale)], locale);

/** The pin the buyer put on the map; without one, a search for the written address. */
export function mapHref(address: string, latitude?: number | null, longitude?: number | null): string {
  const query = latitude != null && longitude != null ? `${latitude},${longitude}` : address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** A visit was promised for a later day: the second "no answer" waits for it. */
export const isPromisedLater = (trip: Pick<Trip, "next_attempt_on">, today: string): boolean => trip.next_attempt_on !== null && trip.next_attempt_on > today;
