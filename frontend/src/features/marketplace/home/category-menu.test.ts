import { describe, expect, it, vi } from "vitest";
import { headerCategories } from "@/server/queries/marketplace-home";
import type { Facets, PublicCard } from "../live/public-contract";
import { categoryMenu } from "./category-menu";

// the header list is built by a server module, which refuses to load outside a server build
vi.mock("server-only", () => ({}));

const option = (key: string) => ({ key, name_ar: key, name_en: key, swatch_hex: null, count: 1 });
const facets = (filters: Facets["filters"] = []): Facets => ({ categories: [], brands: [], price: { min: null, max: null }, filters });
const type = (key: string) => ({ key, name_ar: key, name_en: key, count: 0 });

describe("category hover panel", () => {
  it("lists the newest products and links each finish to the filtered list", () => {
    const card = { slug: "oak", name_ar: "أرو", name_en: "Oak", product_type_key: "wallpaper" } as PublicCard;
    const columns = categoryMenu("wallpaper", facets([{ key: "finish", name_ar: "", name_en: "", options: [option("matte")] }]), [card]);
    expect(columns).toHaveLength(3);
    expect(columns[1]!.links[0]!.href).toBe("/market/wallpaper?f.finish=matte#cat-products");
  });

  it("offers only the category page when the type has nothing published", () => {
    const columns = categoryMenu("poster", facets(), []);
    expect(columns).toHaveLength(1);
    expect(columns[0]!.links).toEqual([expect.objectContaining({ href: "/market/poster" })]);
  });
});

describe("category list", () => {
  it("always lists the owner's types in order, and keeps a published type it does not name at the end", () => {
    const data = { ...facets(), categories: [{ ...type("c"), types: ["paint", "hdf_flooring", "wood_alternative", "wallpaper"].map(type) }] };
    const keys = headerCategories(data).map((c) => c.key);
    expect(keys).toHaveLength(16);
    expect([...keys.slice(0, 2), ...keys.slice(-2)]).toEqual(["wallpaper", "wood_alternative", "paint", "hdf_flooring"]);
    expect(headerCategories(facets()).map((c) => c.key)).toContain("poster");
  });
});
