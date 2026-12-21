import Link from "next/link";
import { FOOTER_LINKS, SOCIAL_LINKS } from "./landing-brand-links";
import { LandingBrandLegalBar } from "./landing-brand-legal-bar";
import { isMarketplaceOrderingEnabled } from "@/lib/env/public-flags";
import Image from "next/image";
import { directionFor } from "@/lib/i18n/config";
import type { Locale } from "@/lib/i18n/locales";
import type { ThemePreference } from "@/lib/theme/config";
import { brandCopy, PARTNER_BRANDS, type PartnerBrand } from "./landing-brand-content";
import { bukra, hurme } from "./landing-brand-fonts";
import { LandingBrandFaq } from "./landing-brand-faq";
import { LandingBrandHeader } from "./landing-brand-header";
import { LandingBrandMobileHeader } from "./landing-brand-mobile-header";
import { BrandIcon, SocialIcon } from "./landing-brand-icons";
import { MobileCta, MobileExperience, MobileFooter, MobileHero, MobileHow, MobileRoles, MobileServices, MobileWhy } from "./landing-brand-mobile";
import { LandingBrandMarket } from "./landing-brand-market";
import { PartnersMarquee } from "./partners-marquee";
import { MarketplaceImagesProvider } from "../../marketplace/live/image-urls";
import type { PublicCard } from "../../marketplace/live/public-contract";
import type { HomeCategory } from "../../marketplace/home/home-types";
import type { MarketplaceImageMap } from "@/lib/storage/marketplace-images";
import { AUDIENCES } from "@/lib/taxonomy/audiences";
import { HeroAccordion } from "./hero-accordion";
import { AUDIENCE_CARDS, HERO_ACCORDION, type AudienceCardContent, type HeroAccordionContent } from "./landing-sections";
import { AUDIENCE_CARDS_EN, HERO_ACCORDION_EN } from "./landing-sections.en";
import type { DeviceClass } from "@/lib/cloudflare/device-hint";
import styles from "./landing-brand.module.css";

/**
 * One layout of a section. With a known `device` only that layout is rendered, with no hiding class (the page is never half-hidden by the
 * 700 px breakpoint: a phone turned sideways keeps the phone layout). Without one (local dev, direct origin, tests) both are rendered and the
 * CSS breakpoint picks, as before.
 */
function Variant({ kind, device, className, children }: { kind: DeviceClass; device?: DeviceClass; className?: string; children: React.ReactNode }) {
  if (device && device !== kind) return null;
  const hide = device ? undefined : kind === "desktop" ? styles.onlyDesktop : styles.onlyMobile;
  const joined = [hide, className].filter(Boolean).join(" ");
  return <div className={joined || undefined}>{children}</div>;
}

/** The public Landing page (brand identity, design-system v1.1.0). Server component; interactive parts are the header, product chips and FAQ. */
/** `market.open` shows the cart in the header; `market.live` (newest real products) replaces the sample cards in the product section. */
export type LandingMarket = { open: boolean; live: PublicCard[]; images: MarketplaceImageMap; categories?: HomeCategory[] };

/** The Arabic landing's hero and audience cards, when the Admin published a version of them (English keeps its built-in copy). */
export type LandingSite = { hero?: HeroAccordionContent | null; cards?: AudienceCardContent[] | null };

export function LandingBrand({ site = {}, market = { open: false, live: [], images: {} }, signedIn = false, partners = PARTNER_BRANDS, locale = "ar", theme = "system", device }: { device?: DeviceClass; theme?: ThemePreference; site?: LandingSite; market?: LandingMarket; signedIn?: boolean; partners?: readonly PartnerBrand[]; locale?: Locale }) {
  const c = brandCopy(locale);
  const dir = directionFor(locale);
  const audienceCards = locale === "en" ? AUDIENCE_CARDS_EN : (site.cards ?? AUDIENCE_CARDS);
  const hero = locale === "en" ? HERO_ACCORDION_EN : (site.hero ?? HERO_ACCORDION);
  // A signed-in visitor already has an account: every "create account" action leads to it instead.
  const joinHref = signedIn ? "/home" : "/auth/sign-up";

  return (
    <div id="top" lang={locale} dir={dir} className={`${styles.page} ${styles.themed} ${hurme.variable} ${bukra.variable}`}>
      <h1 className={styles.srOnly}>{c.hero.title} {c.hero.accent} {c.hero.titleTail}</h1>
      {/* The header sits outside the hero so it stays pinned for the whole page; together they draw one frame. */}
      <Variant kind="desktop" device={device} className={styles.stickyBar}>
        <LandingBrandHeader showCart={market.open && isMarketplaceOrderingEnabled()} signedIn={signedIn} theme={theme} />
      </Variant>
      <Variant kind="mobile" device={device} className={styles.stickyBar}>
        <div className={styles.mBar}><LandingBrandMobileHeader showCart={market.open && isMarketplaceOrderingEnabled()} signedIn={signedIn} locale={locale} theme={theme} /></div>
      </Variant>
      <main>
      <Variant kind="desktop" device={device}>
      <section className={styles.heroWrap}>
        <div className={styles.hero}>
          <HeroAccordion content={hero} priorityImage />
        </div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileHero locale={locale} hero={site.hero ?? undefined} /></Variant>

      <Variant kind="desktop" device={device}>
      <section id="roles" className={styles.section}>
        <p className={styles.eyebrow}>{c.roles.eyebrow}</p>
        <h2>{c.roles.title}</h2>
        <div className={styles.roles}>
          {audienceCards.map((r) => (
            <a key={r.slug} href={`/for/${r.slug}`} className={styles.role}>
              <div className={styles.roleImg}>
                <Image src={`/landing-brand/${r.img}.jpg`} quality={65} alt="" fill sizes="(max-width: 900px) 40vw, 240px" />
                <i><BrandIcon name={r.icon} size={22} /></i>
              </div>
              <div className={styles.roleBody}>
                <h3>{r.title}</h3>
                <p>{r.body}</p>
                <span className={styles.more}>{c.roles.more}<BrandIcon name="arrow" size={16} className={styles.flip} /></span>
              </div>
            </a>
          ))}
        </div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileRoles signedIn={signedIn} locale={locale} cards={site.cards ?? undefined} /></Variant>

      <Variant kind="desktop" device={device}>
      <section id="services" className={styles.servicesWrap}>
        <div className={styles.services}>
          <div className={styles.servicesCopy}>
            <p className={styles.eyebrow}>{c.services.eyebrow}</p>
            <h2>{c.services.title}</h2>
            <p className={styles.lead}>{c.services.body}</p>
            <ul className={styles.serviceItems}>
              {c.services.items.map((s) => (
                <li key={s.title}><BrandIcon name={s.icon} size={28} /><strong>{s.title}</strong><span>{s.body}</span></li>
              ))}
            </ul>
          </div>
          <div className={styles.servicesImg}><Image src="/landing-brand/room.jpg" quality={65} alt="" fill sizes="(max-width: 900px) 100vw, 480px" /></div>
        </div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileServices locale={locale} /></Variant>

      <section id="market" className={`${styles.section} ${styles.market}`}>
        <div className={styles.marketHead}>
          <div>
            <p className={styles.eyebrow}>{c.market.eyebrow}</p>
            <h2>{c.market.title}</h2>
            <p className={styles.lead}>{c.market.body}</p>
          </div>
          <Link className={styles.btnDark} href="/market">{c.market.browse}<BrandIcon name="arrow" size={18} className={styles.flip} /></Link>
        </div>
        <MarketplaceImagesProvider images={market.images}><LandingBrandMarket live={market.live} categories={market.categories} locale={locale} /></MarketplaceImagesProvider>
      </section>

      <Variant kind="desktop" device={device}>
      <section id="how" className={`${styles.section} ${styles.how}`}>
        <div><p className={styles.eyebrow}>{c.how.eyebrow}</p><h2>{c.how.title}</h2></div>
        <ol>
          {c.how.steps.map((s, i) => (
            <li key={s.title}>
              <div><b>{i + 1}</b><BrandIcon name={s.icon} size={30} /></div>
              <strong>{s.title}</strong><span>{s.body}</span>
            </li>
          ))}
        </ol>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileHow locale={locale} /></Variant>

      <Variant kind="desktop" device={device}>
      <section id="why" className={styles.whyWrap}>
        <div className={styles.why}>
          <div><p className={styles.eyebrow}>{c.why.eyebrow}</p><h2>{c.why.title}</h2></div>
          <ul>
            {c.why.items.map((w) => (
              <li key={w.title}><BrandIcon name={w.icon} size={30} /><strong>{w.title}</strong><span>{w.body}</span></li>
            ))}
          </ul>
        </div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileWhy locale={locale} /></Variant>

      <Variant kind="desktop" device={device}>
      <section id="experience" className={`${styles.section} ${styles.experience}`}>
        <div>
          <p className={styles.eyebrow}>{c.experience.eyebrow}</p>
          <h2>{c.experience.title}</h2>
          <p className={styles.lead}>{c.experience.body}</p>
          <ul>
            {c.experience.items.map((e) => <li key={e.label}><BrandIcon name={e.icon} size={26} />{e.label}</li>)}
          </ul>
        </div>
        <div className={styles.devices}><Image src="/landing-brand/devices.jpg" quality={65} alt={c.experience.alt} width={1400} height={518} sizes="(max-width: 900px) 100vw, 640px" /></div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileExperience locale={locale} /></Variant>

      <section className={styles.partnersWrap}>
        <div className={styles.partners}>
          <div><h2>{c.partners.title}</h2><p>{c.partners.body}</p></div>
          <PartnersMarquee partners={partners} label={c.partners.title} dir={dir} />
        </div>
      </section>

      <section id="faq" className={`${styles.section} ${styles.faq}`}>
        <div className={styles.faqIntro}><h2>{c.faq.title}</h2><p>{c.faq.body}</p></div>
        <div className={styles.faqImg}><Image src="/landing-brand/faqimg.jpg" quality={65} alt="" fill sizes="240px" /></div>
        <LandingBrandFaq locale={locale} />
      </section>

      <Variant kind="desktop" device={device}>
      <section className={styles.ctaWrap}>
        <div className={styles.cta}>
          <div>
            <h2>{c.cta.title} <span>{c.cta.accent}</span></h2>
            <p>{c.cta.body}</p>
            <div className={styles.heroButtons}>
              <a className={styles.btnLight} href="#market"><BrandIcon name="grid" size={20} />{c.cta.discover}</a>
              <a className={styles.btnOutline} href={joinHref}><BrandIcon name="user-plus" size={18} />{signedIn ? c.nav.account : c.cta.create}</a>
            </div>
          </div>
          <div className={styles.ctaImg}><Image src="/landing-brand/cta.jpg" quality={65} alt="" fill sizes="(max-width: 900px) 100vw, 520px" /></div>
        </div>
      </section>
      </Variant>
      <Variant kind="mobile" device={device}><MobileCta signedIn={signedIn} locale={locale} /></Variant>
      </main>

      <Variant kind="desktop" device={device}>
      <footer id="footer" className={styles.footer}>
        <div className={styles.footerGrid}>
          <div className={styles.footBrand}>
            <a href="#top" className={styles.footLogo}><Image className={styles.markLight} src="/landing-brand/mark-navy.png" alt="" width={34} height={52} /><Image className={styles.markDark} src="/landing-brand/mark-cream.png" alt="" width={34} height={52} /><span>{c.brand}</span></a>
            <small>{c.footer.tagline}</small>
          </div>
          <p>{c.footer.about}</p>
          {([[c.footer.quick, c.footer.quickLinks], [c.footer.platform, c.footer.platformLinks], [c.footer.support, c.footer.supportLinks]] as const).map(([title, links]) => (
            <div key={title} className={styles.footCol}><strong>{title}</strong>{links.map((l) => <a key={l} href={FOOTER_LINKS[l] ?? "#top"}>{l}</a>)}</div>
          ))}
          <div className={styles.footCol}>
            <strong>{c.footer.follow}</strong>
            <div className={styles.social}>
              {(["facebook", "instagram", "tiktok"] as const).map((n) => <a key={n} href={SOCIAL_LINKS[n]} target="_blank" rel="noopener noreferrer" aria-label={n}><SocialIcon name={n} /></a>)}
            </div>
          </div>
        </div>
        <LandingBrandLegalBar locale={locale} />
      </footer>
      </Variant>
      <Variant kind="mobile" device={device}><MobileFooter locale={locale} /></Variant>
    </div>
  );
}
