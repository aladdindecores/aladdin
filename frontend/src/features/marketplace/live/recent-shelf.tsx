"use client";

import { useEffect, useState } from "react";
import { useRecentlyViewed } from "../home/recently-viewed";
import type { Locale } from "../marketplace-types";
import { MarketplaceImagesProvider } from "./image-urls";
import type { PublicCard } from "./public-contract";
import type { MarketplaceImageMap } from "@/lib/storage/marketplace-images";
import { ProductCard } from "./product-card";
import { Shelf } from "./product-shelf";

type Answer = { items: PublicCard[]; images: MarketplaceImageMap };

/**
 * "Previously browsed products" (Noon): the products this browser opened before, newest first, without the one on the
 * page, drawn with the same card as every other shelf. The browser keeps them in localStorage and sends only the slugs (never
 * anywhere else); the full cards are read from the public catalogue through `/market/recent`. Until the browser has
 * opened another product the shelf is not drawn.
 */
export function RecentShelf({ currentSlug, title, locale }: { currentSlug: string; title: string; locale: Locale }) {
  const viewed = useRecentlyViewed().filter((i) => i.slug !== currentSlug);
  const key = viewed.map((i) => i.slug).join("\n");
  const [answer, setAnswer] = useState<{ key: string; data: Answer } | null>(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const qs = new URLSearchParams();
    for (const i of viewed) qs.append("s", i.slug);
    fetch(`/market/recent?${qs.toString()}`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Answer>) : null))
      .then((data) => (data ? setAnswer({ key, data }) : undefined))
      .catch(() => undefined);
    return () => controller.abort();
    // `key` stands for the list: a new list of products is a new request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const data = answer && answer.key === key ? answer.data : null;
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
