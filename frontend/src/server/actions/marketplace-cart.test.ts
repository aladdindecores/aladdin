import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc }) }));
vi.mock("@/server/auth/client-rate-limit", () => ({ clientRateLimit: async () => ({ outcome: "allowed" }) }));
vi.mock("@/server/media/marketplace-public-images", () => ({ marketplacePublicImageUrls: async () => undefined }));

import { quoteMarketplaceCartAction } from "./marketplace-cart";

beforeEach(() => rpc.mockReset().mockResolvedValue({ data: { lines: [], sellers: [] }, error: null }));
const sent = async (qty?: unknown) => {
  await quoteMarketplaceCartAction([{ slug: "p-a", sku: "A", ...(qty === undefined ? {} : { qty: qty as number }) }], "cairo", null);
  return rpc.mock.calls[0]?.[1].p_lines;
};

describe("quoteMarketplaceCartAction", () => {
  it("sends the quantity, which decides the delivery size", async () => {
    expect(await sent(40)).toEqual([{ slug: "p-a", sku: "A", qty: 40 }]);
  });
  it("still prices a line without one", async () => {
    expect(await sent()).toEqual([{ slug: "p-a", sku: "A" }]);
  });
  it.each([0, -1, 1.5, 100000, "4", Number.NaN])("asks the database nothing for quantity %s", async (qty) => {
    expect(await sent(qty)).toBeUndefined();
  });
});
