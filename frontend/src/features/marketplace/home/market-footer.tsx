"use client";

import { FacebookLogoIcon, InstagramLogoIcon, TiktokLogoIcon } from "@phosphor-icons/react";
import Image from "next/image";
import Link from "next/link";
import { isMarketplaceOrderingEnabled } from "@/lib/env/public-flags";
import { useAuthGateLinks } from "../live/auth-gate-links";
import { useCartViewer } from "../live/viewer-context";
import type { Locale } from "../marketplace-types";
import { label, type HomeCategory } from "./home-types";
import { DEFAULT_MARKET_FOOTER, type MarketFooterContent } from "./market-chrome";
import styles from "./market-frame.module.css";

const copy = {
  ar: { myAccount: "حسابي", signIn: "تسجيل الدخول", register: "إنشاء حساب", orders: "طلباتي", cart: "السلة", returns: "المرتجعات" },
  en: { myAccount: "My account", signIn: "Sign in", register: "Create account", orders: "My orders", cart: "Cart", returns: "Returns" },
} as const;

const SOCIAL = [
  { key: "facebook", name: "Facebook", Glyph: FacebookLogoIcon },
  { key: "instagram", name: "Instagram", Glyph: InstagramLogoIcon },
  { key: "tiktok", name: "TikTok", Glyph: TiktokLogoIcon },
] as const;

/** The Marketplace storefront footer. Every link is a page that exists. */
export function MarketFooter({ locale, categories, logoHref = "/market", content = DEFAULT_MARKET_FOOTER }: { locale: Locale; categories: HomeCategory[]; logoHref?: string; content?: MarketFooterContent }) {
  const t = copy[locale];
  const { signedIn } = useCartViewer();
  const auth = useAuthGateLinks(locale);
  const account: [string, string][] = signedIn ? [[t.myAccount, "/home"]] : [[t.signIn, "/auth/sign-in"], [t.register, "/auth/sign-up"]];
  if (isMarketplaceOrderingEnabled()) account.push([t.orders, "/market/orders"], [t.cart, "/market/cart"], [t.returns, "/market/returns"]);
  const linksOf = (links: MarketFooterContent["help"]) => links.map((link): [string, string] => [label(link.label, locale), link.href]);
  const columns: { title: string; links: [string, string][] }[] = [
    { title: label(content.titles.shop, locale), links: categories.slice(0, 4).map((c): [string, string] => [label(c.label, locale), c.href]) },
    { title: label(content.titles.help, locale), links: linksOf(content.help) },
    { title: label(content.titles.account, locale), links: account },
    { title: label(content.titles.business, locale), links: linksOf(content.business) },
  ];
  return (
    <footer className={styles.footer}>
      {auth.gate}
      <div className={styles.footerPanel}>
        <div className={styles.footerBrand}>
          <Link href={logoHref} className={styles.logo} style={{ justifySelf: "start" }}><Image src="/landing-brand/mark-cream.png" alt="" width={56} height={56} /><span>ALADDIN</span></Link>
          <p>{label(content.about, locale)}</p>
          <div className={styles.social}>
            {SOCIAL.filter(({ key }) => content.social[key]).map(({ key, name, Glyph }) => <a key={key} href={content.social[key]} target="_blank" rel="noopener noreferrer" aria-label={name}><Glyph size={26} weight="fill" aria-hidden="true" /></a>)}
          </div>
        </div>
        {columns.filter((column) => column.links.length > 0).map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 data-plain="">{column.title}</h2>
            <ul>
              {column.links.map(([text, href]) => <li key={`${href}|${text}`}><Link href={href} onClick={(e) => auth.open(href, e)}>{text}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
