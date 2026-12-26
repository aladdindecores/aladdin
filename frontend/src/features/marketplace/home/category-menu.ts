import { productPagePath } from "@/lib/marketplace/product-link";
import type { Facets, PublicCard } from "../live/public-contract";
import type { MenuColumn } from "./home-types";
import type { Localized } from "./marketplace-sections";

const PRODUCTS = 6;
const OPTIONS = 8;

const l = (en: string, ar: string): Localized => ({ en, ar });
const both = (o: { name_ar: string; name_en: string }) => l(o.name_en || o.name_ar, o.name_ar || o.name_en);

/** The finish and colour filters of one type, as the options a category page and its hover panel offer. */
export function finishOptions(type: string, facets: Facets) {
  return ["finish", "color"].flatMap((attribute) =>
    (facets.filters.find((f) => f.key === attribute)?.options ?? []).map((o) => ({
      key: `${attribute}-${o.key}`,
      label: both(o),
      swatch: o.swatch_hex,
      href: `/market/${type}?f.${attribute}=${o.key}#cat-products`,
    })),
  );
}

/** The hover panel of one category: its newest products, its finishes and colours, and the whole category. */
export function categoryMenu(type: string, facets: Facets, newest: PublicCard[]): MenuColumn[] {
  const columns: MenuColumn[] = [
    { title: l("Products", "المنتجات"), links: newest.slice(0, PRODUCTS).map((p) => ({ label: both(p), href: productPagePath(p.slug, p.product_type_key) })) },
    { title: l("Colour and finish", "اللون والتشطيب"), links: finishOptions(type, facets).slice(0, OPTIONS).map((o) => ({ label: o.label, href: o.href })) },
    { title: l("Shop", "تسوق"), links: [{ label: l("All in this category", "كل منتجات القسم"), href: `/market/${type}` }] },
  ];
  return columns.filter((c) => c.links.length > 0);
}
