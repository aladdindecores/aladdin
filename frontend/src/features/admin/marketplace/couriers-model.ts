import type { Trip, TripState } from "@/features/marketplace/courier/courier-model";

/** The couriers page of the console (ADR-0046, stage 4): the shape of `admin_marketplace_couriers`. */
export type WaitingTrip = Trip & { since: string | null };
export type OpenTrip = Trip & { id: string; state: TripState; courier_user_id: string; since: string };
export type BlockedCode = { order_id: string; order_number: string; buyer_name: string; seller_name: string; by: "aladdin" | "seller" | "pickup" };
export type CourierRow = {
  user_id: string;
  name: string | null;
  phone: string | null;
  is_active: boolean;
  has_role: boolean;
  open_trips: number;
  cash_egp: number;
  handed: { id: string; amount_egp: number; at: string } | null;
};
export type CouriersBoardData = { waiting: WaitingTrip[]; out: OpenTrip[]; blocked: BlockedCode[]; couriers: CourierRow[] };

export const COURIER_TABS = ["waiting", "out", "cash", "team"] as const;
export type CourierTab = (typeof COURIER_TABS)[number];

export const cashRows = (couriers: CourierRow[]): CourierRow[] => couriers.filter((c) => c.cash_egp > 0 || c.handed).sort((a, b) => Number(!a.handed) - Number(!b.handed));
export const availableCouriers = (couriers: CourierRow[]): CourierRow[] => couriers.filter((c) => c.is_active && c.has_role);

/** The tab with work in it: orders without a courier, then cash somebody says they handed over. */
export function firstTab(data: CouriersBoardData): CourierTab {
  if (data.waiting.length) return "waiting";
  if (data.couriers.some((c) => c.handed)) return "cash";
  return data.out.length ? "out" : "waiting";
}
