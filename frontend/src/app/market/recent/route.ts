import { NextResponse } from "next/server";
import { brandSlug } from "@/lib/marketplace/brand-slug";
import { getServerSupabase } from "@/lib/supabase/server";
import { clientRateLimit } from "@/server/auth/client-rate-limit";
import { marketplacePublicImageUrls } from "@/server/media/marketplace-public-images";
import { loadPublicCatalogPage, loadPublicProduct, type PublicCard } from "@/server/queries/marketplace-public";
import { isMarketplacePreviewEnabled } from "@/lib/env";

export const dynamic = "force-dynamic";

const SLUG = /^[a-z0-9-]{1,120}$/;
const MAX_PAGES = 3;

/**
 * The card of one product, found by its slug: the public product read says whether it is still published and gives its
 * current SKU, type and brand; the catalogue is then asked for that SKU (there is no card-by-slug read), page by page.
 */
async function cardBySlug(slug: string): Promise<PublicCard | null> {
  const product = await loadPublicProduct(slug);
  if (!product) return null;
  const query = product.variants[0]?.sku ?? product.name_en;
  const brand = brandSlug(product.brand);
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await loadPublicCatalogPage({ query, type: product.product_type_key, brands: brand ? [brand] : [], sort: "newest", page, limit: 60 });
    const card = result?.items.find((item) => item.slug === slug);
    if (card) return card;
    if (!result || result.items.length < 60) break;
  }
  return null;
}

/**
 * `/market/recent?s=<slug>&s=...` — the full cards of the products this browser opened before, for the
 * "Previously browsed products" shelf. The browser sends only slugs; a product that is no longer published is not returned.
 * At most eight, in the order asked; nothing is stored.
 */
export async function GET(request: Request) {
  const headers = { "cache-control": "private, max-age=60" } as const;
  if (!isMarketplacePreviewEnabled()) return NextResponse.json({ items: [], images: {} }, { headers });
  const params = new URL(request.url).searchParams;
  const slugs = params.getAll("s");
  const asked = slugs.slice(0, 8).filter((slug) => SLUG.test(slug));
  if (asked.length === 0) return NextResponse.json({ items: [], images: {} }, { headers });
  const limited = await clientRateLimit("market-suggest", request.headers);
  if (limited.outcome === "limited") return NextResponse.json({ items: [], images: {} }, { status: 429, headers: { "retry-after": String(limited.retryAfterSeconds ?? 60) } });
  const found = await Promise.all(asked.map(cardBySlug));
  const items = found.filter((c): c is PublicCard => c !== null);
  const images = await marketplacePublicImageUrls(await getServerSupabase(), items.flatMap((i) => [i.image_id, ...(i.image_ids ?? [])]));
  return NextResponse.json({ items, images }, { headers });
}
