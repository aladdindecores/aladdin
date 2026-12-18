"use client";

import Link from "next/link";
import { useState } from "react";
import { ShareIcon, StorefrontIcon } from "@/components/ui/icons";
import type { Locale } from "../marketplace-types";
import { fmtNum, liveCopy } from "./live-copy";
import { deliveryCopy } from "./live-delivery-copy";
import { OfficialBadge, ProductCard } from "./product-card";
import { Shelf } from "./product-shelf";
import { PUBLIC_PAGE_SIZE, type PublicPage, type PublicSeller } from "./public-contract";
import { Stars } from "./rating";
import styles from "../marketplace-v2.module.css";
import store from "../marketplace-store.module.css";
import base from "../marketplace.module.css";

const copy = {
  ar: { share: "مشاركة", copied: "تم نسخ الرابط", rating: "تقييم البائع", ratingsTitle: "تقييمات البائع", basedOn: (n: string) => `بناءً على ${n} تقييم`, none: "لا توجد تقييمات بعد", since: "بائع منذ", all: "كل منتجات هذا البائع", viewAll: "عرض الكل", ratings: (n: string) => `${n} تقييم` },
  en: { share: "Share", copied: "Link copied", rating: "Seller rating", ratingsTitle: "Seller ratings & reviews", basedOn: (n: string) => `Based on ${n} ratings`, none: "No ratings yet", since: "Seller since", all: "All products by this seller", viewAll: "View all", ratings: (n: string) => `${n} ratings` },
} as const;

/** "March, 2025" in the reader's language; UTC so the server and the browser agree on the month. */
function monthYear(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

function ShareButton({ label, done }: { label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* the visitor closed the share sheet, or the clipboard is unavailable */
    }
  };
  return (
    <button type="button" className={styles.spShare} onClick={() => void share()}>
      {copied ? done : label}
      <ShareIcon size={16} aria-hidden="true" />
    </button>
  );
}

/**
 * The seller's page, as Noon draws its seller page: a cover band, the logo and name, the seller's rating and the day it
 * joined on the side, the rating bars beside them, then every product it sells. Ratings are the published ratings of
 * the showroom's products (the Marketplace has no separate seller rating); nothing here invents a figure. Browse-only: there
 * is deliberately NO contact element (how a buyer reaches a showroom is not decided yet).
 */
export function SellerStorefront({ locale, seller, page, pageNo, logo = null, cover = null, all = false }: { locale: Locale; seller: PublicSeller; page: PublicPage | null; pageNo: number; logo?: string | null; cover?: string | null; all?: boolean }) {
  const t = liveCopy[locale];
  const d = deliveryCopy[locale];
  const c = copy[locale];
  const total = page ? Number(page.total) : 0;
  const pages = Math.max(1, Math.ceil(total / PUBLIC_PAGE_SIZE));
  const href = (n: number) => `/market/${seller.slug}?all=1${n > 1 ? `&page=${n}` : ""}`;
  // the first view is a shelf (Noon); VIEW ALL opens the paged grid
  const showAll = all || pageNo > 1;
  const count = Number(seller.rating_count ?? 0);
  const avg = seller.rating_avg ?? null;
  const hist = (seller.rating_hist ?? [0, 0, 0, 0, 0]).map(Number);
  return (
    <div className={base.browser}>
      <div className={styles.spCover}>
        {cover ? <img src={cover} alt="" className={styles.spCoverImg} decoding="async" fetchPriority="high" /> : null}
        <ShareButton label={c.share} done={c.copied} />
      </div>
      <div className={styles.spBody}>
        <aside className={styles.spSide}>
          <span className={styles.spLogo}>
            {logo ? (
              <img src={logo} alt="" width={112} height={112} decoding="async" />
            ) : (
              <StorefrontIcon size={44} aria-hidden="true" />
            )}
          </span>
          <h1 className={styles.spName} data-plain>
            {seller.name}
            {seller.official ? <OfficialBadge locale={locale} /> : null}
          </h1>
          {seller.description ? <p className={styles.spAbout} data-testid="seller-description">{seller.description}</p> : null}
          <p className={styles.storeCount}>{d.storeProducts(fmtNum(total, locale))}</p>
          <div className={styles.spCards}>
            <div className={styles.spCard}>
              <h2>{c.rating}</h2>
              {avg !== null && count > 0 ? (
                <>
                  <p className={styles.spBig}>{fmtNum(avg, locale)} <Stars value={avg} size={20} /></p>
                  <p className={styles.spMuted}>{c.ratings(fmtNum(count, locale))}</p>
                </>
              ) : (
                <p className={styles.spMuted}>{c.none}</p>
              )}
            </div>
            {seller.since ? (
              <div className={styles.spCard}>
                <h2>{c.since}</h2>
                <p className={styles.spStrong}>{monthYear(seller.since, locale)}</p>
              </div>
            ) : null}
          </div>
        </aside>

        <section className={styles.spRatings} aria-labelledby="sp-ratings">
          <h2 id="sp-ratings">{c.ratingsTitle}</h2>
          {avg !== null && count > 0 ? (
            <div className={styles.spSummary}>
              <div>
                <p className={styles.spHuge}>{fmtNum(avg, locale)}</p>
                <Stars value={avg} size={22} />
                <p className={styles.spMuted}>{c.basedOn(fmtNum(count, locale))}</p>
              </div>
              <ul className={styles.spBars}>
                {hist.map((n, i) => (
                  <li key={i}>
                    <span>{fmtNum(5 - i, locale)}</span>
                    <span className={styles.spBar}><span style={{ width: `${count ? Math.round((n / count) * 100) : 0}%` }} /></span>
                    <span>{fmtNum(count ? Math.round((n / count) * 100) : 0, locale)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={styles.spMuted}>{c.none}</p>
          )}
        </section>
      </div>

      {!page || page.items.length === 0 ? (
        <div className={base.empty}>
          <h2>{t.noMatchTitle}</h2>
        </div>
      ) : showAll ? (
        <>
          <div className={styles.spAllHead}>
            <h2 data-plain>{c.all}</h2>
          </div>
          <ul className={styles.grid}>
            {page.items.map((item) => (
              <li key={item.slug}>
                <ProductCard item={item} locale={locale} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Shelf
          id="sp-products"
          title={c.all}
          locale={locale}
          dir={locale === "ar" ? "rtl" : "ltr"}
          six
          more={{ href: href(1), label: c.viewAll, button: true }}
          items={page.items.slice(0, 12).map((item) => ({ key: item.slug, node: <ProductCard item={item} locale={locale} /> }))}
        />
      )}

      {showAll && pages > 1 ? (
        <nav aria-label={t.page(fmtNum(pageNo, locale), fmtNum(pages, locale))}>
          <ul className={store.pager}>
            <li>{pageNo > 1 ? <Link className={store.pageBtn} href={href(pageNo - 1)}>{t.prev}</Link> : <span className={store.pageBtn}>{t.prev}</span>}</li>
            <li><span className={store.pageBtn}>{t.page(fmtNum(pageNo, locale), fmtNum(pages, locale))}</span></li>
            <li>{pageNo < pages ? <Link className={store.pageBtn} href={href(pageNo + 1)}>{t.next}</Link> : <span className={store.pageBtn}>{t.next}</span>}</li>
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
