import { gradePrice, SIZES, type Size, type Speed, type Zone } from "@/lib/marketplace/delivery-prices";
import { parseSettingNumber } from "@/lib/marketplace/payment-settings";

/** `marketplace_seller_delivery_plan_get`: who delivers this showroom's orders, and its own prices per zone. */
export type PlanPrice = {
  size: Size;
  speed: Speed;
  /** What Aladdin's courier costs there: the usual price. */
  reference_egp: number;
  live_egp: number | null;
  /** Waits for Aladdin; `live_egp` keeps working meanwhile. */
  pending_egp: number | null;
  change_requested: boolean;
  request_note: string | null;
};
export type PlanZone = { zone: Zone; reached: boolean; served: boolean; days: [number, number]; prices: PlanPrice[] };
export type DeliveryPlan = {
  on: boolean;
  mode: "aladdin" | "self";
  /** `self` only while it is chosen and allowed. */
  effective: "aladdin" | "self";
  self_delivery: "none" | "approved" | "all";
  allowed: boolean;
  request: "none" | "asked" | "approved" | "refused";
  review_note: string | null;
  fast: boolean;
  seller_offers: boolean;
  allow_percent: number;
  approve_percent: number;
  zones: PlanZone[];
};
export type ZonePriceChange = { zone: Zone; size: Size; speed: Speed; price_egp: number | null };

export const cellKey = (zone: Zone, size: Size, speed: Speed) => `${zone}.${size}.${speed}`;
export const reachedZones = (plan: DeliveryPlan) => plan.zones.filter((z) => z.reached);
export const planPrice = (zone: PlanZone, size: Size, speed: Speed) => zone.prices.find((p) => p.size === size && p.speed === speed)!;
/** The number in the field: what the showroom asked for last, waiting or working. */
export const storedPrice = (p: PlanPrice) => p.pending_egp ?? p.live_egp;

/** Why the "deliver myself" choice is open or closed. */
export function selfState(plan: DeliveryPlan): "allowed" | "none" | "asked" | "refused" | "closed" {
  if (plan.allowed) return "allowed";
  if (plan.self_delivery === "none") return "closed";
  return plan.request === "asked" || plan.request === "refused" ? plan.request : "none";
}

/** The cheapest normal price of Aladdin's courier, and where. */
export function startingPrice(plan: DeliveryPlan): { zone: Zone; price: number } | null {
  let best: { zone: Zone; price: number } | null = null;
  for (const zone of plan.zones) {
    const price = Number(planPrice(zone, "light", "normal").reference_egp);
    if (zone.served && (!best || price < best.price)) best = { zone: zone.zone, price };
  }
  return best;
}

const MAX_PRICE = 20000;
/** null = empty, undefined = not a price. */
function read(text: string): number | null | undefined {
  if (text.trim() === "") return null;
  const n = parseSettingNumber(text, 0);
  return n === null || n > MAX_PRICE ? undefined : n;
}

/** What was typed over the stored prices: the changes to send, and what is wrong with each field. */
export function readPrices(plan: DeliveryPlan, typed: Record<string, string>): { changes: ZonePriceChange[]; errors: Record<string, "number" | "fastLow"> } {
  const changes: ZonePriceChange[] = [];
  const errors: Record<string, "number" | "fastLow"> = {};
  for (const zone of reachedZones(plan)) {
    for (const size of SIZES) {
      const value = (speed: Speed) => {
        const text = typed[cellKey(zone.zone, size, speed)];
        const stored = storedPrice(planPrice(zone, size, speed));
        const price = text === undefined ? stored : read(text);
        if (price === undefined) errors[cellKey(zone.zone, size, speed)] = "number";
        else if (price !== stored) changes.push({ zone: zone.zone, size, speed, price_egp: price });
        return price ?? null;
      };
      const normal = value("normal");
      const fast = plan.fast ? value("fast") : null;
      if (normal !== null && fast !== null && fast < normal) errors[cellKey(zone.zone, size, "fast")] = "fastLow";
    }
  }
  return { changes, errors };
}

export type PriceDrop = ZonePriceChange & { from: number; price_egp: number };
/** Changes that fall to less than half of the price that works now: probably a missing digit, so the page asks first. */
export function bigDrops(plan: DeliveryPlan, changes: ZonePriceChange[]): PriceDrop[] {
  return changes.flatMap((c) => {
    const price = planPrice(plan.zones.find((z) => z.zone === c.zone)!, c.size, c.speed);
    const from = Number(price.live_egp ?? price.pending_egp ?? 0);
    return c.price_egp !== null && c.price_egp * 2 < from ? [{ ...c, price_egp: c.price_egp, from }] : [];
  });
}

export type PriceHint = { kind: "change" | "waiting" | "willWait" | "above" | "usual"; tone: "danger" | "warning" | "muted"; /** Above the usual price. */ percent?: number };

/** The one line under a price. `text` is undefined while the stored price is shown. */
export function priceHint(p: PlanPrice, text: string | undefined, plan: DeliveryPlan): PriceHint {
  const stored = storedPrice(p);
  const price = text === undefined ? stored : read(text);
  if (price === stored && stored !== null) {
    if (p.change_requested) return { kind: "change", tone: "danger" };
    if (p.pending_egp !== null) return { kind: "waiting", tone: "warning" };
  }
  if (price !== null && price !== undefined) {
    const grade = gradePrice(price, p.reference_egp, plan);
    // a price that is not above the working one never waits
    if (grade === "held" && price !== stored && price > (p.live_egp ?? -1)) return { kind: "willWait", tone: "warning" };
    if (grade !== "fine" && p.reference_egp > 0) return { kind: "above", tone: "warning", percent: (price / p.reference_egp - 1) * 100 };
  }
  return { kind: "usual", tone: "muted" };
}

/** A self-delivering showroom with no working price delivers nowhere. */
export const hasWorkingPrice = (plan: DeliveryPlan) => reachedZones(plan).some((z) => z.prices.some((p) => p.speed === "normal" && p.live_egp !== null));
