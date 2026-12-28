import type { Size, Speed, Zone } from "@/lib/marketplace/delivery-prices";

/** One row of `admin_marketplace_showroom_delivery`. */
export type ShowroomPrice = {
  zone: Zone;
  size: Size;
  speed: Speed;
  live_egp: number | null;
  pending_egp: number | null;
  reference_egp: number;
  percent: number | null;
  status: "waiting" | "high" | "accepted" | "fine";
  change_requested: boolean;
  request_note: string | null;
  revision: number;
};
export type Showroom = {
  organization_id: string;
  name: string;
  effective: "aladdin" | "self";
  request: "none" | "asked" | "approved" | "refused";
  review_note: string | null;
  phone: string | null;
  email: string | null;
  email_confirmed: boolean;
  prices: ShowroomPrice[];
};

export const PRICE_STATES = ["waiting", "high", "asked", "accepted", "fine"] as const;
export type PriceState = (typeof PRICE_STATES)[number];

/** What the row is waiting for: a price the admin asked to change waits for the showroom, not for the admin. */
export const priceState = (price: ShowroomPrice): PriceState => (price.change_requested ? "asked" : price.status);

export const waitingCount = (showrooms: Showroom[]): number =>
  showrooms.reduce((sum, s) => sum + (s.request === "asked" ? 1 : 0) + s.prices.filter((p) => priceState(p) === "waiting").length, 0);
