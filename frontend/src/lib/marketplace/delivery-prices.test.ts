import { describe, expect, it } from "vitest";
import {
  DELIVERY_PRICES_START as START,
  changedPaths,
  deliveryPricesSchema,
  gradePrice,
  priceFor,
  readDraft,
  sizeFor,
  toDraft,
  type DeliveryDraft,
  type DeliveryPrices,
} from "./delivery-prices";

const edit = (change: (p: DeliveryPrices) => void) => {
  const p = structuredClone(START);
  change(p);
  return p;
};
const typed = (change: (d: DeliveryDraft) => void, stored = START) => {
  const d = toDraft(stored);
  change(d);
  return readDraft(d, stored);
};
const OWN = { days: [1, 3], light: [70, 120], medium: [250, 400], heavy: [700, 1000] } as const;

// The same numbers as supabase/tests/498 and 499: the page and the database must agree.
describe("sizeFor", () => {
  it.each([
    ["wall_panel", 39, "medium"],
    ["wall_panel", 40, "heavy"],
    ["wallpaper", 49, "light"],
    ["wallpaper", 50, "medium"],
    ["poster", 1000, "light"],
    ["armored_door", 1, "heavy"],
    ["a_new_type", 1, "medium"],
  ])("%s × %i is %s", (type, qty, size) => {
    expect(sizeFor(START, type, qty)).toBe(size);
  });
});

describe("priceFor", () => {
  it("takes the zone of the governorate", () => {
    expect(priceFor(START, "cairo", "new-cairo", "wall_panel", 12)).toEqual({ zone: "z1", own: false, size: "medium", raised: false, normal: 200, fast: 300, days: [1, 2] });
    expect(priceFor(START, "assiut", null, "wall_panel", 12)?.normal).toBe(900);
  });
  it("follows the zone of a place with an exception, and says when the quantity raised the size", () => {
    expect(priceFor(START, "qalyubia", "banha", "wall_panel", 40)).toMatchObject({ zone: "z2", size: "heavy", raised: true, normal: 1200 });
    expect(priceFor(START, "qalyubia", "obour", "wall_panel", 40)).toMatchObject({ zone: "z1", normal: 600 });
  });
  it("uses a place's own prices even when its zone is off", () => {
    const p = edit((d) => {
      d.places["cairo/maadi"] = { own: { days: [1, 3], light: [70, 120], medium: [250, 400], heavy: [700, 1000] } };
      d.zones.z1.on = false;
    });
    expect(priceFor(p, "cairo", "maadi", "wall_panel", 1)).toMatchObject({ own: true, normal: 250, fast: 400, days: [1, 3] });
    expect(priceFor(p, "cairo", "new-cairo", "wall_panel", 1)).toBeNull();
  });
  it("is null for a place we do not deliver to, and for an unknown one", () => {
    expect(priceFor(edit((d) => { d.places["matrouh/siwa"] = { off: true }; }), "matrouh", "siwa", "paint", 1)).toBeNull();
    expect(priceFor(START, "atlantis", null, "paint", 1)).toBeNull();
  });
  it("has no fast price while fast is off", () => {
    expect(priceFor(edit((d) => { d.fast_enabled = false; }), "cairo", null, "paint", 1)?.fast).toBeNull();
  });
});

describe("gradePrice", () => {
  it.each([
    [72, 60, "fine"],
    [73, 60, "high"],
    [90, 60, "high"],
    [91, 60, "held"],
    [300, 200, "high"],
    [301, 200, "held"],
    [1, 0, "held"],
    [0, 0, "fine"],
  ])("%i against %i is %s", (price, reference, grade) => {
    expect(gradePrice(price, reference, START)).toBe(grade);
  });
});

describe("deliveryPricesSchema", () => {
  const refused = (p: unknown) => {
    const result = deliveryPricesSchema.safeParse(p);
    return result.success ? null : result.error.issues[0]!.path.join(".");
  };
  it("takes the start values", () => {
    expect(refused(START)).toBeNull();
  });
  it.each<[string, (p: DeliveryPrices) => void]>([
    ["zones.z1.medium.0", (p) => { p.zones.z1.medium[0] = -1; }],
    ["zones.z1.medium.0", (p) => { p.zones.z1.medium[0] = 200.5; }],
    ["zones.z2.heavy.1", (p) => { p.zones.z2.heavy[1] = 20001; }],
    ["zones.z1.light.1", (p) => { p.zones.z1.light[1] = 59; }],
    ["zones.z1.days.1", (p) => { p.zones.z1.days = [3, 2]; }],
    ["governorates.suez", (p) => { delete p.governorates.suez; }],
    ["governorates.atlantis", (p) => { p.governorates.atlantis = "z1"; }],
    ["places.cairo/atlantis", (p) => { p.places["cairo/atlantis"] = { off: true }; }],
    ["types.paint.raise_at", (p) => { p.types.paint!.raise_at = 10000; }],
    ["approve_percent", (p) => { p.approve_percent = 10; }],
    ["platform_offer.min_egp", (p) => { p.platform_offer = { on: true, min_egp: null, zones: ["z1"], last_day: "2027-01-31", max_showrooms: 3 }; }],
    ["platform_offer.zones", (p) => { p.platform_offer = { on: true, min_egp: 3000, zones: [], last_day: "2027-01-31", max_showrooms: 3 }; }],
    ["platform_offer.last_day", (p) => { p.platform_offer = { on: true, min_egp: 3000, zones: ["z1"], last_day: null, max_showrooms: 3 }; }],
    ["platform_offer.last_day", (p) => { p.platform_offer = { on: true, min_egp: 3000, zones: ["z1"], last_day: "2027-02-31", max_showrooms: 3 }; }],
    ["platform_offer.max_showrooms", (p) => { p.platform_offer.max_showrooms = 0; }],
    ["platform_offer.max_showrooms", (p) => { p.platform_offer.max_showrooms = 21; }],
  ])("refuses %s", (path, change) => {
    expect(refused(edit(change))).toBe(path);
  });
  it("takes a fast price below the normal one while fast is off", () => {
    expect(refused(edit((p) => { p.fast_enabled = false; p.zones.z1.light = [60, 0]; }))).toBeNull();
  });
  it("refuses two rules for one place", () => {
    expect(refused({ ...START, places: { "cairo/maadi": { zone: "z2", off: true } } })).toMatch(/^places\.cairo\/maadi/);
  });
});

describe("readDraft", () => {
  it("gives back what it was given", () => {
    expect(typed(() => {})).toEqual({ prices: START, errors: {} });
  });
  it("reads Arabic digits", () => {
    expect(typed((d) => { d.zones.z1.medium = ["٣٥٠", "٤٠٠"]; }).prices?.zones.z1.medium).toEqual([350, 400]);
  });
  it.each(["", "-1", "12.5", "20001", "abc"])("refuses a price of '%s' on its own field", (value) => {
    expect(typed((d) => { d.zones.z1.medium[0] = value; })).toEqual({ prices: null, errors: { "zones.z1.medium.0": "number" } });
  });
  it("names a fast price below the normal one, days in the wrong order and limits in the wrong order", () => {
    expect(typed((d) => { d.zones.z1.light[1] = "59"; }).errors).toEqual({ "zones.z1.light.1": "fast" });
    expect(typed((d) => { d.zones.z1.days = ["3", "2"]; }).errors).toEqual({ "zones.z1.days.1": "days" });
    expect(typed((d) => { d.approve_percent = "10"; }).errors).toEqual({ approve_percent: "limits" });
  });
  it("never lets a hidden field block the save", () => {
    const off = typed((d) => { d.zones.z3.on = false; d.zones.z3.heavy[0] = "x"; });
    expect(off.prices?.zones.z3).toEqual({ ...START.zones.z3, on: false });
    const slow = typed((d) => { d.fast_enabled = false; d.zones.z1.light[1] = ""; });
    expect(slow.prices?.zones.z1.light).toEqual([60, 110]);
    const noOffer = typed((d) => { d.platform_offer.min_egp = "x"; d.platform_offer.max_showrooms = ""; });
    expect(noOffer.prices?.platform_offer).toEqual(START.platform_offer);
  });
  it("keeps the typed offer while it is off, and asks for each part when it is on", () => {
    expect(typed((d) => { d.platform_offer = { on: false, min_egp: "3000", zones: ["z1"], last_day: "2027-01-31", max_showrooms: "3" }; }).prices?.platform_offer.min_egp).toBe(3000);
    expect(typed((d) => { d.platform_offer.on = true; }).errors).toEqual({ "platform_offer.min_egp": "number", "platform_offer.zones": "required", "platform_offer.last_day": "required" });
  });
  it("reads a place with its own prices", () => {
    const own = { days: ["1", "3"], light: ["70", "120"], medium: ["250", "400"], heavy: ["700", "1000"] } as never;
    expect(typed((d) => { d.places["cairo/maadi"] = { own }; }).prices?.places["cairo/maadi"]).toEqual({ own: OWN });
  });
});

describe("changedPaths", () => {
  it("is empty for the same values in another order", () => {
    const p = edit((d) => { d.places = { "cairo/maadi": { off: true }, ...d.places }; });
    const q = edit((d) => { d.places["cairo/maadi"] = { off: true }; });
    expect(changedPaths(p, q)).toEqual([]);
  });
  it("names each changed value, and a place as a whole", () => {
    expect(changedPaths(START, edit((d) => { d.zones.z1.medium = [350, 400]; d.governorates.suez = "z1"; d.places = {}; }))).toEqual(
      ["governorates.suez", "places.qalyubia/obour", "zones.z1.medium.0", "zones.z1.medium.1"]);
  });
});
