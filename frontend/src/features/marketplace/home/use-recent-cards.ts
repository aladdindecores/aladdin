"use client";

import { useEffect, useState } from "react";
import type { MarketplaceImageMap } from "@/lib/storage/marketplace-images";
import type { PublicCard } from "../live/public-contract";
import { useRecentlyViewed } from "./recently-viewed";

export type RecentCards = { items: PublicCard[]; images: MarketplaceImageMap };

/**
 * The products this browser opened before, newest first, as they are published now. The browser keeps the list in
 * localStorage and sends only the slugs; `/market/recent` answers with today's cards and leaves out a product that was
 * withdrawn, whose photo and page no longer open. Null until the answer arrives, and when there is nothing to ask.
 */
export function useRecentCards(exceptSlug?: string): RecentCards | null {
  const slugs = useRecentlyViewed().map((i) => i.slug).filter((slug) => slug !== exceptSlug);
  const key = slugs.join("\n");
  const [answer, setAnswer] = useState<{ key: string; data: RecentCards } | null>(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const qs = new URLSearchParams(key.split("\n").map((slug) => ["s", slug]));
    fetch(`/market/recent?${qs.toString()}`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<RecentCards>) : null))
      .then((data) => (data ? setAnswer({ key, data }) : undefined))
      .catch(() => undefined);
    return () => controller.abort();
  }, [key]);
  return answer && answer.key === key ? answer.data : null;
}
