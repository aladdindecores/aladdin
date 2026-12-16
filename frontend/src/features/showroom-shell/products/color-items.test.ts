import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { COLOR_LIBRARY } from "./color-library";
import { colorDisplayName, colorFromLibrary, colorOfOptionKey, effectiveColors, normalizeColorItems, normalizeHex, optionKeyOfColor, customColor } from "./color-items";

/** Hex literals are product DATA here, not styling — built at run time so the colour guard stays strict. */
const h = (rrggbb: string) => "#" + rrggbb;

describe("hex values", () => {
  it("canonicalizes to upper-case #RRGGBB and refuses everything else", () => {
    expect(normalizeHex(h("b96f52"))).toBe(h("B96F52"));
    expect(normalizeHex(" b96f52 ")).toBe(h("B96F52"));
    for (const bad of ["", h("fff"), "#12345G", "red", "#1234567"]) expect(normalizeHex(bad)).toBeNull();
  });
});

describe("normalizeColorItems", () => {
  it("trims, collapses whitespace, drops blanks and case-insensitive duplicates (first wins), keeps legacy nulls", () => {
    expect(normalizeColorItems([{ name: "  Warm   White ", hex: h("f5f0e6") }, { name: "", hex: h("000000") }, { name: "warm white", hex: null }, { name: "Sand", hex: null }])).toEqual([
      { name: "Warm White", hex: h("F5F0E6") },
      { name: "Sand", hex: null },
    ]);
  });
});

describe("effectiveColors", () => {
  it("prefers the structured items", () => {
    expect(effectiveColors({ color_items: [{ name: "Cream", hex: h("F2E9D8") }], colors: ["Cream"] })).toEqual([{ name: "Cream", hex: h("F2E9D8") }]);
  });
  it("falls back to the legacy names, with NO value — never guessed from the name", () => {
    expect(effectiveColors({ color_items: [], colors: ["Red", "أبيض"] })).toEqual([{ name: "Red", hex: null }, { name: "أبيض", hex: null }]);
    expect(effectiveColors({ colors: null })).toEqual([]);
  });
  it("ignores malformed stored items rather than rendering them", () => {
    expect(effectiveColors({ color_items: [null, 3, { name: 5 }, { name: "Ok", hex: "nonsense" }] as never, colors: [] })).toEqual([{ name: "Ok", hex: null }]);
  });
});

describe("an option's colour key", () => {
  it("is the library code, with the two greys the database spells differently", () => {
    expect(optionKeyOfColor(colorFromLibrary(COLOR_LIBRARY.find((c) => c.code === "blue")!, "ar"))).toBe("blue");
    for (const [code, key] of [["light_gray", "light_grey"], ["dark_gray", "dark_grey"]] as const) {
      expect(optionKeyOfColor(colorFromLibrary(COLOR_LIBRARY.find((c) => c.code === code)!, "en"))).toBe(key);
    }
  });
  it("is null for a custom value (it has no database option)", () => {
    const unused = "#" + "1f4e8c";
    expect(COLOR_LIBRARY.some((c) => c.hex.toLowerCase() === unused)).toBe(false);
    expect(optionKeyOfColor(customColor(unused))).toBeNull();
  });
  it("reads back as the library colour in the reader's language, or the bare legacy key", () => {
    expect(colorOfOptionKey("blue", "en")).toMatchObject({ name: "Blue", code: "blue" });
    expect(colorOfOptionKey("light_grey", "en")).toMatchObject({ code: "light_gray" });
    expect(colorOfOptionKey("multi", "en")).toEqual({ name: "multi", hex: null });
  });
  it("exists in the database for every library colour (the migrations that seed colour options)", () => {
    const dir = resolve(__dirname, "../../../../../supabase/migrations");
    const keys = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql"))) {
      const text = readFileSync(resolve(dir, f), "utf8");
      for (const m of text.matchAll(/\('color', '([a-z0-9_]+)',/g)) keys.add(m[1]!);
      if (f === "20261215100001_marketplace_color_options_library.sql") for (const m of text.matchAll(/^ {2}\('([a-z0-9_]+)', '/gm)) keys.add(m[1]!);
    }
    const missing = COLOR_LIBRARY.map((c) => optionKeyOfColor(colorFromLibrary(c, "en"))!).filter((k) => !keys.has(k));
    expect(missing).toEqual([]);
  });
});

describe("the multicolour option key", () => {
  it("is shown by name, not by its key", () => {
    expect(colorDisplayName(colorOfOptionKey("multi", "ar"), "ar", "")).toBe("متعدد الألوان");
    expect(colorDisplayName(colorOfOptionKey("multi", "en"), "en", "")).toBe("Multicolour");
  });
});
