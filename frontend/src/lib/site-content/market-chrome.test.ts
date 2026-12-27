import { describe, expect, it } from "vitest";
import { setCategory } from "@/features/admin/site-content/sections";
import { DEFAULT_MARKET_FOOTER, withOverrides } from "@/features/marketplace/home/market-chrome";
import { DEFAULT_MARKETPLACE_HOME } from "@/features/marketplace/home/marketplace-sections";
import { fromMarketplaceHome, toMarketplaceHome } from "./marketplace-home";
import { pageContentSchema } from "./schema";

const wallpaper = { key: "wallpaper", label: { ar: "ورق حائط", en: "Wallpaper" }, href: "/market/wallpaper", image: "/assets/pages/marketplace/type-wallpaper.webp" };

describe("editable category names, pictures and footer", () => {
  it("survive saving and loading a page", () => {
    const content = { ...DEFAULT_MARKETPLACE_HOME, categories: { wallpaper: { name: { ar: "ورق", en: "Paper" } } }, footer: DEFAULT_MARKET_FOOTER };
    const page = pageContentSchema.parse(JSON.parse(JSON.stringify(fromMarketplaceHome(content))));
    expect(toMarketplaceHome(page)).toEqual(content);
  });

  it("override only what was filled in", () => {
    const [same] = withOverrides([wallpaper]);
    expect(same).toEqual(wallpaper);
    const [changed] = withOverrides([wallpaper], { wallpaper: { name: { ar: "", en: "Paper" }, image: "/assets/x.webp" } });
    expect(changed).toMatchObject({ label: { ar: "ورق حائط", en: "Paper" }, image: "/assets/x.webp" });
  });

  it("leave nothing behind once emptied", () => {
    const page = fromMarketplaceHome(DEFAULT_MARKETPLACE_HOME);
    const set = setCategory(page, "wallpaper", { name: { ar: "ورق", en: "" } });
    expect(set.categories).toEqual({ wallpaper: { name: { ar: "ورق", en: "" } } });
    expect(setCategory(set, "wallpaper", { name: { ar: "", en: "" } })).not.toHaveProperty("categories");
  });

  it("refuse a footer link that is not a site path or https", () => {
    const footer = { ...DEFAULT_MARKET_FOOTER, help: [{ label: { ar: "أ", en: "a" }, href: "javascript:alert(1)" }] };
    expect(pageContentSchema.safeParse({ schema: 1, sections: [], footer }).success).toBe(false);
  });
});
