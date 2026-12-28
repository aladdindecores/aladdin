"use client";

import { useRecentCards } from "../home/use-recent-cards";
import type { Locale } from "../marketplace-types";
import { MarketplaceImagesProvider } from "./image-urls";
import { ProductCard } from "./product-card";
import { Shelf } from "./product-shelf";

/**
 * "Previously browsed products" (Noon): the products this browser opened before, newest first, without the one on the
 * page, drawn with the same card as every other shelf. Until the browser has opened another
 * product the shelf is not drawn.
 */
export function RecentShelf({ currentSlug, title, locale }: { currentSlug: string; title: string; locale: Locale }) {
  const data = useRecentCards(currentSlug);
  if (!data || data.items.length === 0) return null;
  return (
    <MarketplaceImagesProvider images={data.images}>
      <Shelf
        id="pdp-recent"
        title={title}
        locale={locale}
        dir={locale === "ar" ? "rtl" : "ltr"}
        six
        items={data.items.map((item) => ({ key: item.slug, node: <ProductCard item={item} locale={locale} /> }))}
      />
    </MarketplaceImagesProvider>
  );
}
