import { beforeEach, describe, expect, it, vi } from "vitest";

const loadPublicSellerCover = vi.fn();
vi.mock("@/server/media/seller-logo", () => ({ loadPublicSellerCover: (slug: string) => loadPublicSellerCover(slug) }));
vi.mock("@/server/auth/client-rate-limit", () => ({ clientRateLimit: async () => ({ outcome: "allowed" }) }));

import { GET } from "./route";

const call = (slug: string) => GET(new Request(`http://x/market/seller-cover/${slug}`), { params: Promise.resolve({ slug }) });

describe("seller cover route", () => {
  beforeEach(() => loadPublicSellerCover.mockReset());

  it("answers 404 for a malformed slug without touching storage", async () => {
    expect((await call("Bad Slug!")).status).toBe(404);
    expect(loadPublicSellerCover).not.toHaveBeenCalled();
  });

  it("answers 404 when the seller has no public logo", async () => {
    loadPublicSellerCover.mockResolvedValue(null);
    expect((await call("some-shop")).status).toBe(404);
  });

  it("serves only image bytes, hardened, and keeps them in the browser for minutes", async () => {
    loadPublicSellerCover.mockResolvedValue({ bytes: new Uint8Array([1, 2, 3]).buffer, mimeType: "image/png" });
    const res = await call("some-shop");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-security-policy")).toBe("sandbox");
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("refuses a stored type that is not an image", async () => {
    loadPublicSellerCover.mockResolvedValue({ bytes: new ArrayBuffer(1), mimeType: "text/html" });
    expect((await call("some-shop")).status).toBe(404);
  });
});
