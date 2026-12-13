import { NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { marketplaceImageSrc } from "@/lib/storage/marketplace-images";
import { clientRateLimit } from "@/server/auth/client-rate-limit";
import { marketplacePublicImageUrls } from "@/server/media/marketplace-public-images";
import { loadPublicCatalogPage } from "@/server/queries/marketplace-public";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { productPagePath } from "@/lib/marketplace/product-link";

export const dynamic = "force-dynamic";

/**
 * `/market/suggest?q=` — the search box's suggestions: up to ten published products whose name, brand or code
 * matches, each with its small picture and its page. It reads through the same public catalogue function as the
 * results page, so a draft, an unpublished product or a suspended seller never appears. Nothing is stored.
 */
export async function GET(request: Request) {
  const headers = { "cache-control": "private, max-age=30" } as const;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!isMarketplacePreviewEnabled() || q.length < 2) return NextResponse.json({ items: [] }, { headers });
  const limited = await clientRateLimit("market-suggest", request.headers);
  if (limited.outcome === "limited") return NextResponse.json({ items: [] }, { status: 429, headers: { "retry-after": String(limited.retryAfterSeconds ?? 60) } });
  const page = await loadPublicCatalogPage({ query: q, sort: "newest", page: 1, limit: 10 });
  const items = page?.items ?? [];
  const images = await marketplacePublicImageUrls(await getServerSupabase(), items.map((i) => i.image_id));
  return NextResponse.json(
    {
      items: items.map((i) => ({
        slug: i.slug,
        name_ar: i.name_ar,
        name_en: i.name_en,
        image: i.image_id ? marketplaceImageSrc(images, i.image_id, "thumb") : null,
        href: productPagePath(i.slug, i.product_type_key),
      })),
    },
    { headers },
  );
}
