import { z } from "zod";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { parseSettingNumber } from "./payment-settings";

/**
 * The Marketplace delivery price list (ADR-0046, stage 2). The database checks the same document in
 * `app.marketplace_delivery_prices_check` and prices orders with it: change a rule in both places.
 */
export const ZONES = ["z1", "z2", "z3"] as const;
export type Zone = (typeof ZONES)[number];
export const SIZES = ["light", "medium", "heavy"] as const;
export type Size = (typeof SIZES)[number];
export type Speed = "normal" | "fast";

/** `days` is from-to after the showroom has the order ready; each size is [normal, fast]. */
export type PriceRow<N> = { days: [N, N] } & Record<Size, [N, N]>;
/** Exactly one of: another zone, not delivered, its own prices. */
export type PlaceRule<N> = { zone?: Zone; off?: true; own?: PriceRow<N> };
type PriceDocument<N, Empty> = {
  zones: Record<Zone, PriceRow<N> & { on: boolean }>;
  governorates: Record<string, Zone>;
  /** Keyed `governorate/city`. */
  places: Record<string, PlaceRule<N>>;
  /** `raise_at`: the quantity that raises the size one step; 0 never raises it. */
  types: Record<string, { size: Size; raise_at: N }>;
  fast_enabled: boolean;
  fast_by: "aladdin" | "all";
  seller_offers: boolean;
  platform_offer: { on: boolean; min_egp: N | Empty; zones: Zone[]; last_day: string | Empty; /** the most showrooms of one cart it pays for */ max_showrooms: N };
  allow_percent: N;
  approve_percent: N;
};
export type DeliveryPrices = PriceDocument<number, null>;
/** The same document while it is typed: every number is the text of its field. */
export type DeliveryDraft = PriceDocument<string, never>;
/** What is wrong with a field; each has a message in the catalog. */
export type DeliveryError = "number" | "fast" | "days" | "limits" | "required" | "invalid";

const MAX_PRICE = 20000;
const MAX_DAYS = 30;
const MAX_SHOWROOMS = 20;
const whole = (min: number, max: number) =>
  z.number({ invalid_type_error: "number", required_error: "number" }).int("number").min(min, "number").max(max, "number");
const pair = z.tuple([whole(0, MAX_PRICE), whole(0, MAX_PRICE)]);
const row = { days: z.tuple([whole(0, MAX_DAYS), whole(0, MAX_DAYS)]).refine(([from, to]) => from <= to, { message: "days", path: [1] }), light: pair, medium: pair, heavy: pair };
const zone = z.enum(ZONES);
const zoneRow = z.object({ on: z.boolean(), ...row }).strict();

const isPlace = (key: string) => {
  const [governorate, city, ...rest] = key.split("/");
  return rest.length === 0 && (CITIES_BY_GOVERNORATE[governorate ?? ""] ?? []).some((c) => c.value === city);
};
const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

export const deliveryPricesSchema = z
  .object({
    zones: z.object({ z1: zoneRow, z2: zoneRow, z3: zoneRow }).strict(),
    governorates: z.record(zone).superRefine((value, ctx) => {
      const known = GOVERNORATE_OPTIONS.map((g) => g.value);
      for (const key of new Set([...known, ...Object.keys(value)])) {
        if (!known.includes(key) || !(key in value)) ctx.addIssue({ code: "custom", message: "invalid", path: [key] });
      }
    }),
    places: z.record(z.object({ zone: zone.optional(), off: z.literal(true).optional(), own: z.object(row).strict().optional() }).strict()).superRefine((value, ctx) => {
      const keys = Object.keys(value);
      if (keys.length > 300) ctx.addIssue({ code: "custom", message: "invalid" });
      for (const key of keys) {
        if (!isPlace(key) || Object.keys(value[key]!).length !== 1) ctx.addIssue({ code: "custom", message: "invalid", path: [key] });
      }
    }),
    // a type added to the database later must not close this page: the database knows the full list
    types: z.record(z.object({ size: z.enum(SIZES), raise_at: whole(0, 9999) }).strict()),
    fast_enabled: z.boolean(),
    fast_by: z.enum(["aladdin", "all"]),
    seller_offers: z.boolean(),
    platform_offer: z
      .object({ on: z.boolean(), min_egp: whole(1, 1_000_000).nullable(), zones: z.array(zone), last_day: z.string().refine(isDay, "required").nullable(), max_showrooms: whole(1, MAX_SHOWROOMS) })
      .strict()
      .superRefine((offer, ctx) => {
        if (!offer.on) return;
        if (offer.min_egp === null) ctx.addIssue({ code: "custom", message: "number", path: ["min_egp"] });
        if (offer.zones.length === 0) ctx.addIssue({ code: "custom", message: "required", path: ["zones"] });
        if (offer.last_day === null) ctx.addIssue({ code: "custom", message: "required", path: ["last_day"] });
      }),
    allow_percent: whole(0, 500),
    approve_percent: whole(0, 500),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.approve_percent < p.allow_percent) ctx.addIssue({ code: "custom", message: "limits", path: ["approve_percent"] });
    if (!p.fast_enabled) return;
    const rows: [string[], PriceRow<number>][] = ZONES.map((z) => [["zones", z], p.zones[z]]);
    for (const [key, rule] of Object.entries(p.places)) if (rule.own) rows.push([["places", key, "own"], rule.own]);
    for (const [path, prices] of rows) {
      for (const size of SIZES) {
        // a normal price that is itself wrong is already named
        if (prices[size][1] < prices[size][0] && prices[size][0] <= MAX_PRICE) ctx.addIssue({ code: "custom", message: "fast", path: [...path, size, 1] });
      }
    }
  });

// ---------------------------------------------------------------------------
// The page: typed text in, a document or the wrong fields out
// ---------------------------------------------------------------------------
const mapRow = <A, B>(r: PriceRow<A>, f: (value: A) => B): PriceRow<B> => ({
  days: [f(r.days[0]), f(r.days[1])],
  light: [f(r.light[0]), f(r.light[1])],
  medium: [f(r.medium[0]), f(r.medium[1])],
  heavy: [f(r.heavy[0]), f(r.heavy[1])],
});
const mapValues = <A, B>(o: Record<string, A>, f: (value: A, key: string) => B): Record<string, B> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]));

export function toDraft(p: DeliveryPrices): DeliveryDraft {
  const zoneDraft = (z: Zone) => ({ on: p.zones[z].on, ...mapRow(p.zones[z], String) });
  return {
    ...p,
    zones: { z1: zoneDraft("z1"), z2: zoneDraft("z2"), z3: zoneDraft("z3") },
    governorates: { ...p.governorates },
    places: mapValues(p.places, (rule) => (rule.own ? { own: mapRow(rule.own, String) } : { ...rule }) as PlaceRule<string>),
    types: mapValues(p.types, (type) => ({ size: type.size, raise_at: String(type.raise_at) })),
    platform_offer: { on: p.platform_offer.on, min_egp: String(p.platform_offer.min_egp ?? ""), zones: [...p.platform_offer.zones], last_day: p.platform_offer.last_day ?? "", max_showrooms: String(p.platform_offer.max_showrooms) },
    allow_percent: String(p.allow_percent),
    approve_percent: String(p.approve_percent),
  };
}

/**
 * The document the typed fields make, or null with what is wrong by path (`zones.z1.medium.0`).
 * A field that is not on the screen never blocks the save: it goes back to its stored value.
 */
export function readDraft(d: DeliveryDraft, stored: DeliveryPrices): { prices: DeliveryPrices | null; errors: Record<string, DeliveryError> } {
  const read = (raw: string) => parseSettingNumber(raw, 0) as number; // null is refused by the schema, on its own field
  const usable = (n: number | null, max: number) => n !== null && n <= max;

  const readRow = (typed: PriceRow<string>, old: PriceRow<number> | undefined, hidden: boolean): PriceRow<number> => {
    const r = mapRow(typed, read);
    if (hidden && old && !(r.days.every((n) => usable(n, MAX_DAYS)) && r.days[0] <= r.days[1])) r.days = old.days;
    for (const size of SIZES) {
      const price = r[size];
      if (hidden && old && !usable(price[0], MAX_PRICE)) price[0] = old[size][0];
      if ((hidden || !d.fast_enabled) && !usable(price[1], MAX_PRICE)) price[1] = old?.[size][1] ?? price[0];
      if (hidden && d.fast_enabled) price[1] = Math.max(price[0], price[1]);
    }
    return r;
  };
  const zoneRowOf = (z: Zone) => ({ on: d.zones[z].on, ...readRow(d.zones[z], stored.zones[z], !d.zones[z].on) });
  const offer = d.platform_offer;
  const min = parseSettingNumber(offer.min_egp, 0);
  const showrooms = read(offer.max_showrooms);

  const result = deliveryPricesSchema.safeParse({
    ...d,
    zones: { z1: zoneRowOf("z1"), z2: zoneRowOf("z2"), z3: zoneRowOf("z3") },
    places: mapValues(d.places, (rule, key) => (rule.own ? { own: readRow(rule.own, stored.places[key]?.own, false) } : rule)),
    types: mapValues(d.types, (type) => ({ size: type.size, raise_at: read(type.raise_at) })),
    platform_offer: {
      on: offer.on,
      min_egp: offer.on || (min !== null && min >= 1 && min <= 1_000_000) ? min : null,
      zones: offer.zones,
      last_day: offer.last_day !== "" && (offer.on || isDay(offer.last_day)) ? offer.last_day : null,
      max_showrooms: offer.on || (showrooms >= 1 && usable(showrooms, MAX_SHOWROOMS)) ? showrooms : stored.platform_offer.max_showrooms,
    },
    allow_percent: read(d.allow_percent),
    approve_percent: read(d.approve_percent),
  });
  if (result.success) return { prices: result.data, errors: {} };
  const known = ["number", "fast", "days", "limits", "required"];
  return {
    prices: null,
    errors: Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), (known.includes(issue.message) ? issue.message : "invalid") as DeliveryError])),
  };
}

/** Every value by its path, as `app.marketplace_delivery_prices_leaves`: a place counts as one value. */
function leaves(value: unknown, path: string, out: Map<string, string>): Map<string, string> {
  const whole = /^places\../.test(path) || path === "platform_offer.zones";
  if (!whole && value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) leaves(child, path ? `${path}.${key}` : key, out);
  } else out.set(path, JSON.stringify(value));
  return out;
}

export function changedPaths(a: DeliveryPrices, b: DeliveryPrices): string[] {
  const [from, to] = [leaves(a, "", new Map()), leaves(b, "", new Map())];
  return [...new Set([...from.keys(), ...to.keys()])].filter((key) => from.get(key) !== to.get(key)).sort();
}

// ---------------------------------------------------------------------------
// The rules, for "try a price" and hints. Real orders are priced in the database.
// ---------------------------------------------------------------------------
export function sizeFor(p: DeliveryPrices, type: string, qty: number): Size {
  const rule = p.types[type] ?? { size: "medium" as const, raise_at: 0 };
  const step = SIZES.indexOf(rule.size) + (rule.raise_at > 0 && qty >= rule.raise_at ? 1 : 0);
  return SIZES[Math.min(step, SIZES.length - 1)]!;
}

export type DeliveryPrice = { zone: Zone; own: boolean; size: Size; raised: boolean; normal: number; fast: number | null; days: [number, number] };

/** What Aladdin's courier costs for one product, or null when it does not deliver there. */
export function priceFor(p: DeliveryPrices, governorate: string, city: string | null, type: string, qty: number): DeliveryPrice | null {
  const rule = p.places[`${governorate}/${city}`];
  const key = rule?.zone ?? p.governorates[governorate];
  if (!key || rule?.off) return null;
  const prices = rule?.own ?? (p.zones[key].on ? p.zones[key] : null);
  if (!prices) return null;
  const size = sizeFor(p, type, qty);
  const [normal, fast] = prices[size];
  return { zone: key, own: Boolean(rule?.own), size, raised: size !== (p.types[type]?.size ?? "medium"), normal, fast: p.fast_enabled ? fast : null, days: prices.days };
}

/** A showroom's own price against ours. Exact: one pound above a limit is above it. */
export function gradePrice(price: number, reference: number, limits: { allow_percent: number; approve_percent: number }): "fine" | "high" | "held" {
  if (price * 100 > reference * (100 + limits.approve_percent)) return "held";
  return price * 100 > reference * (100 + limits.allow_percent) ? "high" : "fine";
}

/** The values version 1 is seeded with. The page reads the live ones; this is for tests. */
export const DELIVERY_PRICES_START: DeliveryPrices = {
  zones: {
    z1: { on: true, days: [1, 2], light: [60, 110], medium: [200, 300], heavy: [600, 900] },
    z2: { on: true, days: [2, 4], light: [90, 160], medium: [450, 700], heavy: [1200, 1800] },
    z3: { on: true, days: [3, 6], light: [120, 220], medium: [900, 1400], heavy: [2200, 3200] },
  },
  governorates: {
    cairo: "z1", giza: "z1",
    alexandria: "z2", beheira: "z2", dakahlia: "z2", damietta: "z2", gharbia: "z2", ismailia: "z2",
    "kafr-el-sheikh": "z2", monufia: "z2", "port-said": "z2", qalyubia: "z2", sharqia: "z2", suez: "z2",
    assiut: "z3", aswan: "z3", "beni-suef": "z3", fayoum: "z3", luxor: "z3", matrouh: "z3", minya: "z3",
    "new-valley": "z3", "north-sinai": "z3", qena: "z3", "red-sea": "z3", sohag: "z3", "south-sinai": "z3",
  },
  places: { "qalyubia/obour": { zone: "z1" } },
  types: {
    wallpaper: { size: "light", raise_at: 50 }, poster: { size: "light", raise_at: 0 },
    corner_trim: { size: "light", raise_at: 60 }, curtain: { size: "light", raise_at: 20 },
    cornice: { size: "medium", raise_at: 60 }, skirting: { size: "medium", raise_at: 60 },
    wall_panel: { size: "medium", raise_at: 40 }, wood_alternative: { size: "medium", raise_at: 40 },
    marble_alternative: { size: "medium", raise_at: 20 }, sheeboard: { size: "medium", raise_at: 20 },
    interior_door: { size: "medium", raise_at: 6 }, armored_door: { size: "heavy", raise_at: 0 },
    vinyl_flooring: { size: "medium", raise_at: 20 }, spc_flooring: { size: "medium", raise_at: 20 },
    hdf_flooring: { size: "medium", raise_at: 20 }, paint: { size: "medium", raise_at: 15 },
  },
  fast_enabled: true,
  fast_by: "aladdin",
  seller_offers: true,
  platform_offer: { on: false, min_egp: null, zones: [], last_day: null, max_showrooms: 3 },
  allow_percent: 20,
  approve_percent: 50,
};
