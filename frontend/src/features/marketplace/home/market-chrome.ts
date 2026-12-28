/**
 * The parts of the Marketplace frame an Admin may change: category names and pictures, and the footer. Both live in the
 * published Marketplace home page; anything not set there keeps the built-in value.
 */
import { SOCIAL_LINKS } from "../../landing/brand/landing-brand-links";
import type { HomeCategory } from "./home-types";

type Text = { ar: string; en: string };
type FooterLink = { label: Text; href: string };

/** By product type key. An empty name keeps the catalog's name in that language. */
export type CategoryOverrides = Record<string, { name?: Text; image?: string }>;

export type MarketFooterContent = {
  about: Text;
  /** an empty address hides the icon */
  social: { facebook: string; instagram: string; tiktok: string };
  titles: { shop: Text; help: Text; account: Text; business: Text };
  help: FooterLink[];
  business: FooterLink[];
};

const l = (en: string, ar: string): Text => ({ en, ar });

export const DEFAULT_MARKET_FOOTER: MarketFooterContent = {
  about: l("A marketplace for interior finishing materials and decoration solutions.", "سوق لخامات التشطيب الداخلي وحلول الديكور."),
  social: { facebook: SOCIAL_LINKS.facebook, instagram: SOCIAL_LINKS.instagram, tiktok: SOCIAL_LINKS.tiktok },
  titles: { shop: l("Shop", "تسوق"), help: l("Help", "المساعدة"), account: l("Account", "حسابك"), business: l("For businesses", "للشركات") },
  help: [
    { label: l("Contact us", "تواصل معنا"), href: "/contact" },
    { label: l("Privacy", "الخصوصية"), href: "/legal/privacy" },
    { label: l("Terms", "الشروط"), href: "/legal/terms" },
    { label: l("Data deletion", "حذف البيانات"), href: "/legal/data-deletion" },
  ],
  business: [
    { label: l("Showroom registration", "تسجيل معرض"), href: "/auth/sign-up?type=showroom" },
    { label: l("Supplier sign-up", "انضم كمورد"), href: "/auth/sign-up?type=supplier" },
  ],
};

export function withOverrides(categories: HomeCategory[], overrides?: CategoryOverrides): HomeCategory[] {
  if (!overrides) return categories;
  return categories.map((c) => {
    const o = overrides[c.key];
    return o ? { ...c, label: { ar: o.name?.ar || c.label.ar, en: o.name?.en || c.label.en }, image: o.image || c.image } : c;
  });
}
