import { describe, expect, it, vi } from "vitest";
import { localizeRfqItemNames } from "./commerce";

vi.mock("server-only", () => ({}));

type Client = Parameters<typeof localizeRfqItemNames>[0];
type Items = Parameters<typeof localizeRfqItemNames>[2];

const line = (product_name: string, marketplace_product_id: string | null) =>
  ({ id: product_name, product_name, marketplace_product_id }) as unknown as Items[number];

describe("localizeRfqItemNames", () => {
  it("shows the viewer's language only while the stored name is still the product's", async () => {
    const rpc = vi.fn(async (_: string, args: { p_product_id: string }) => ({
      data: args.p_product_id === "gone" ? null : { name_ar: "بانوه", name_en: "Wall panel" },
    }));
    const items = [line("بانوه", "p1"), line("اسم قديم", "p1"), line("مخفي", "gone"), line("يدوي", null)];
    const out = await localizeRfqItemNames({ rpc } as unknown as Client, "org", items, "en");
    expect(out.map((i) => i.product_name)).toEqual(["Wall panel", "اسم قديم", "مخفي", "يدوي"]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("matches a long name by the 160 characters the line keeps", async () => {
    const long = "ب".repeat(180);
    const rpc = vi.fn(async () => ({ data: { name_ar: long, name_en: "Long panel" } }));
    const out = await localizeRfqItemNames({ rpc } as unknown as Client, "org", [line(long.slice(0, 160), "p1")], "en");
    expect(out[0]?.product_name).toBe("Long panel");
  });
});
