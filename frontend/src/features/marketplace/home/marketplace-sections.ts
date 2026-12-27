/**
 * CONTENT MODEL for the Marketplace home (Change Proposal §11, §13).
 *
 * Campaign surfaces (deals bar, campaign hero, flash-deal window, collection banner) are DATA with an explicit schedule
 * (`startsAt` / `endsAt`, ISO instants). Nothing here carries a fixed campaign date: a surface renders only while "now"
 * is inside its window, and the countdown reads `endsAt`. The built-in content states no offer, so the page never shows
 * an invented one. The catalog-driven sections (categories, new arrivals, rows, verified
 * showrooms) come from the real Marketplace RPCs and need no content.
 *
 * The admin builder stores a published override of `MarketplaceHomeContent` (see `lib/site-content`); until it is wired
 * the defaults below are used.
 */
export type Schedule = { startsAt?: string; endsAt?: string };

export type Localized = { ar: string; en: string };

export type DealsBar = Schedule & { text: Localized; href: string };
export type CampaignHero = Schedule & { eyebrow: Localized; title: Localized; body: Localized; cta: Localized; href: string; image: { src: string; alt: Localized }; offers?: SideOffer[] };
export type SideOffer = { id: string; title: Localized; body: Localized; href: string; icon?: "stock" | "home" };
export type ShortcutIcon = "deals" | "flash" | "discount" | "play" | "voucher" | "reward" | "pros" | "cart" | "orders" | "returns";
export type Shortcut = { id: ShortcutIcon; label: Localized; href: string };
export type PercentBanner = Schedule & { lead: Localized; percent: number; off: Localized; body: Localized; cta: Localized; href: string; images: string[] };
/** No subscription backend exists yet, so this appears only when content publishes it. */
export type Newsletter = { title: Localized; body: Localized };
/** A time-boxed featured rail: real catalog products of one category, with a countdown to `endsAt`. */
export type FlashWindow = { title: Localized; body?: Localized; categoryKey: string; endsAt: string; startsAt?: string };
export type CollectionBanner = Schedule & { title: Localized; body: Localized; cta: Localized; href: string; image: { src: string; alt: Localized } };

export type MarketplaceHomeContent = {
  categories?: import("./market-chrome").CategoryOverrides;
  footer?: import("./market-chrome").MarketFooterContent;
  /** Set only by a page that was arranged or styled in Admin; without it the built-in order applies (`blocksOf`). */
  blocks?: import("./blocks").HomeBlock[];
  /** design of the deals bar, which lives in the header rather than among the blocks */
  dealsBarStyle?: import("./block-style").BlockStyle;
  /** builder preview only: the id the deals bar is picked by */
  dealsBarId?: string;
  dealsBar: DealsBar | null;
  campaignHero: CampaignHero | null;
  shortcuts: Shortcut[];
  flash: FlashWindow | null;
  collectionBanner: CollectionBanner | null;
  percentBanner: PercentBanner | null;
  newsletter: Newsletter | null;
};

const HOME = "/assets/pages/marketplace/home";
const l = (en: string, ar: string): Localized => ({ en, ar });

/**
 * The home built into the application, the same in every environment until Admin publishes its own. It states no offer,
 * discount or date: the deals strip, the flash-deal countdown and the newsletter have nothing behind them yet.
 */
export const DEFAULT_MARKETPLACE_HOME: MarketplaceHomeContent = {
  dealsBar: null,
  campaignHero: {
    eyebrow: l("Finishing materials from verified showrooms", "خامات التشطيب من معارض موثقة"),
    title: l("Finish your space", "شطّب مساحتك"),
    body: l("", ""),
    cta: l("Shop now", "تسوق الآن"),
    href: "/market#catalog",
    image: { src: `${HOME}/hero-lounge.webp`, alt: l("An armchair and a side table with greenery against wood slats and marble", "كرسي وترابيزة عليها زرع أمام شرائح خشب ورخام") },
  },
  shortcuts: [
    { id: "cart", label: l("Cart", "السلة"), href: "/market/cart" },
    { id: "orders", label: l("My orders", "طلباتي"), href: "/market/orders" },
    { id: "returns", label: l("Returns", "المرتجعات"), href: "/market/returns" },
    { id: "pros", label: l("For professionals", "للمحترفين"), href: "/auth/sign-up" },
  ],
  flash: null,
  collectionBanner: {
    title: l("Create your space", "صمم مساحتك"),
    body: l("Material solutions for modern interiors", "خامات لتشطيبات عصرية"),
    cta: l("Shop the collection", "تسوق المجموعة"),
    href: "/market/wall_panel",
    image: { src: `${HOME}/banner.webp`, alt: l("A living room with a linen sofa", "غرفة معيشة بكنبة كتان") },
  },
  percentBanner: {
    lead: l("Wood alternatives", "بدائل الخشب"),
    percent: 0,
    off: l("OFF", "خصم"),
    body: l("Natural finishes for walls and ceilings", "تشطيبات طبيعية للحوائط والأسقف"),
    cta: l("Shop now", "تسوق الآن"),
    href: "/market/wood_alternative",
    images: ["walnut-slats", "oak", "herringbone", "cream-fluted"].map((name) => `${HOME}/swatch-${name}.webp`),
  },
  newsletter: null,
};

/** True while `now` is inside the (open-ended) window. Invalid dates never activate a surface. */
export function isActive(schedule: Schedule, now: Date): boolean {
  const t = now.getTime();
  const start = schedule.startsAt ? Date.parse(schedule.startsAt) : Number.NEGATIVE_INFINITY;
  const end = schedule.endsAt ? Date.parse(schedule.endsAt) : Number.POSITIVE_INFINITY;
  if (Number.isNaN(start) || Number.isNaN(end)) return false;
  return t >= start && t < end;
}

export type Remaining = { done: boolean; days: number; hours: number; minutes: number; seconds: number };

export function remaining(endsAt: string, now: Date): Remaining {
  const end = Date.parse(endsAt);
  const ms = Number.isNaN(end) ? 0 : Math.max(0, end - now.getTime());
  const total = Math.floor(ms / 1000);
  return { done: ms <= 0, days: Math.floor(total / 86400), hours: Math.floor((total % 86400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60 };
}
