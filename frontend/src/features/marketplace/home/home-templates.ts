/**
 * What the Admin page builder starts a new section from. Visitors see a section only after Admin edits and publishes it.
 */
import type { Localized, MarketplaceHomeContent } from "./marketplace-sections";

const HOME = "/assets/pages/marketplace/home";
const OFFERS = "/market#offers";

const l = (en: string, ar: string): Localized => ({ en, ar });

export function homeTemplates(now: Date): MarketplaceHomeContent {
  const flashEnds = new Date(now.getTime() + (12 * 3600 + 36 * 60 + 25) * 1000);
  const lastChance = new Date(now.getTime() + 48 * 3_600_000);
  const when = (locale: string) =>
    new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "short", timeZone: "Africa/Cairo" }).format(lastChance);
  return {
    dealsBar: { text: l("Deals strip text", "نص شريط العروض"), href: OFFERS },
    campaignHero: {
      eyebrow: l(`${when("en-GB")} at 12:00 PM`, `${when("ar-EG-u-nu-latn")} الساعة 12:00 م`),
      title: l("Campaign title", "عنوان الحملة"),
      body: l("", ""),
      cta: l("Shop the deals", "تسوق العروض"),
      href: OFFERS,
      image: { src: `${HOME}/hero-lounge.webp`, alt: l("An armchair and a side table with greenery against wood slats and marble", "كرسي وترابيزة عليها زرع أمام شرائح خشب ورخام") },
      offers: [
        { id: "brands", icon: "stock", title: l("Offer title", "عنوان العرض"), body: l("Offer details", "تفاصيل العرض"), href: OFFERS },
        { id: "decor", icon: "home", title: l("Second offer", "عرض تاني"), body: l("Offer details", "تفاصيل العرض"), href: OFFERS },
      ],
    },
    shortcuts: [
      { id: "deals", label: l("ALADDIN|Deals|Live now", "عروض|علاء الدين|دلوقتي"), href: OFFERS },
      { id: "flash", label: l("Flash sale", "عروض خاطفة"), href: OFFERS },
      { id: "discount", label: l("Extra discount", "خصم إضافي"), href: OFFERS },
      { id: "play", label: l("Play and win", "العب واكسب"), href: OFFERS },
      { id: "voucher", label: l("Vouchers save more", "قسايم توفير"), href: OFFERS },
      { id: "reward", label: l("Reward points", "نقاط المكافآت"), href: OFFERS },
      { id: "pros", label: l("For professionals", "للمحترفين"), href: "/auth/sign-up" },
    ],
    percentBanner: {
      lead: l("Up to", "حتى"),
      percent: 0,
      off: l("OFF", "خصم"),
      body: l("on selected wood alternatives", "على بدائل خشب مختارة"),
      cta: l("Shop now", "تسوق الآن"),
      href: "/market/wood_alternative",
      images: ["walnut-slats", "oak", "herringbone", "cream-fluted"].map((name) => `${HOME}/swatch-${name}.webp`),
    },
    flash: {
      title: l("Flash Deals", "عروض خاطفة"),
      body: l("Limited time offers on selected products", "عروض لفترة محدودة على منتجات مختارة"),
      categoryKey: "wall_coverings_panels",
      endsAt: flashEnds.toISOString(),
    },
    collectionBanner: {
      title: l("Create your space", "صمم مساحتك"),
      body: l("Material solutions for modern interiors", "خامات لتشطيبات عصرية"),
      cta: l("Shop the collection", "تسوق المجموعة"),
      href: "/market/wall_panel",
      image: { src: `${HOME}/banner.webp`, alt: l("A living room with a linen sofa", "غرفة معيشة بكنبة كتان") },
    },
    newsletter: { title: l("Get the latest offers", "اعرف أحدث العروض"), body: l("Be the first to know about new products and special deals.", "كن أول من يعرف المنتجات الجديدة والعروض.") },
  };
}
