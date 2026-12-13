import { beforeEach, describe, expect, it, vi } from "vitest";

const { product, catalog } = vi.hoisted(() => ({ product: vi.fn(), catalog: vi.fn() }));
vi.mock("@/lib/env", () => ({ isMarketplacePreviewEnabled: () => true }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({}) }));
vi.mock("@/server/auth/client-rate-limit", () => ({ clientRateLimit: async () => ({ outcome: "allowed" }) }));
vi.mock("@/server/media/marketplace-public-images", () => ({ marketplacePublicImageUrls: async () => ({}) }));
vi.mock("@/server/queries/marketplace-public", () => ({ loadPublicProduct: product, loadPublicCatalogPage: catalog }));

import { GET } from "./route";

const get = async (query: string) => (await (await GET(new Request(`http://x/market/recent?${query}`))).json()) as { items: { slug: string }[] };
const filler = Array.from({ length: 60 }, (_, i) => ({ slug: `other-${i}`, image_id: null }));

describe("/market/recent", () => {
  beforeEach(() => {
    product.mockReset();
    catalog.mockReset();
  });

  it("finds the card by slug, past the first page of matches", async () => {
    product.mockResolvedValue({ name_en: "Oak", brand: null, product_type_key: "wall_panel", variants: [{ sku: "S-1" }] });
    catalog.mockImplementation(async ({ page }: { page: number }) => ({ items: page === 1 ? filler : [{ slug: "oak-panel", image_id: null }] }));
    expect((await get("s=oak-panel")).items.map((i) => i.slug)).toEqual(["oak-panel"]);
    expect(catalog).toHaveBeenCalledWith(expect.objectContaining({ query: "S-1", type: "wall_panel" }));
  });

  it("leaves out a product that is no longer published and a bad slug", async () => {
    product.mockResolvedValue(null);
    expect((await get("s=gone&s=BAD%20SLUG")).items).toEqual([]);
    expect(product).toHaveBeenCalledTimes(1);
    expect(catalog).not.toHaveBeenCalled();
  });
});
