import { ArrowRightIcon, CaretRightIcon } from "@phosphor-icons/react/ssr";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { productPagePath } from "@/lib/marketplace/product-link";
import { fmtEgp } from "../live/live-copy";
import type { Facets, PublicCard } from "../live/public-contract";
import { ProductCard } from "../live/product-card";
import type { Locale } from "../marketplace-types";
import { finishOptions } from "./category-menu";
import { label, type HomeCategory } from "./home-types";
import { Rail } from "./rail";
import { isSiteMediaSrc } from "@/lib/site-content/image-directories";
import base from "./marketplace-home.module.css";
import styles from "./category-page.module.css";

const copy = {
  ar: { trail: "مسار الصفحة", home: "الرئيسية", shop: "تسوق الآن", picks: "اختيارات مميزة", discover: "شوف أكتر", none: "لسه مفيش منتجات في القسم ده.", others: "منتجات تانية ممكن تعجبك", prev: "السابق", next: "التالي" },
  en: { trail: "Breadcrumb", home: "Home", shop: "Shop now", picks: "Top picks", discover: "Discover more", none: "No products in this category yet.", others: "You may also like", prev: "Previous", next: "Next" },
} as const;

const RAIL = 8;

const nameOf = (p: PublicCard, locale: Locale) => (locale === "ar" ? p.name_ar : p.name_en) || p.name_ar || p.name_en;

/**
 * The page of one product type: banner, finish tiles, newest products, then the catalog list (`children`, the server
 * filtered one). Everything comes from the published catalog, so every environment has the same sections.
 */
export function CategoryPage({ locale, category, categories, facets, items, others, imageSrc, children }: {
  locale: Locale;
  category: HomeCategory;
  categories: HomeCategory[];
  facets: Facets;
  /** the type's newest published products, unfiltered */
  items: PublicCard[];
  /** newest products of other types */
  others: PublicCard[];
  /** the URL of a catalog photo */
  imageSrc: (id: string) => string;
  children: ReactNode;
}) {
  const t = copy[locale];
  const dir = locale === "ar" ? "rtl" : "ltr";
  const name = label(category.label, locale);
  const rail = (cards: PublicCard[], title: string) => (
    <Rail label={title} prev={t.prev} next={t.next} dir={dir}>
      {cards.slice(0, RAIL).map((p) => <li key={p.slug}><ProductCard item={p} locale={locale} /></li>)}
    </Rail>
  );

  // A colour tile shows a product of that colour when one is among the newest, else the colour itself.
  const photoOf = (swatch: string) => items.find((p) => p.image_id && p.colors.some((c) => c.toLowerCase() === swatch.toLowerCase()))?.image_id;

  // The tiles: this type's finishes and colours first, then other types until there are four.
  const tiles = [
    ...finishOptions(category.key, facets).map((o) => {
      const photo = o.swatch ? photoOf(o.swatch) : null;
      return { key: o.key, title: label(o.label, locale), image: o.swatch ? null : category.image, photo, swatch: photo ? null : o.swatch, href: o.href };
    }),
    ...categories.filter((c) => c.key !== category.key).map((c) => ({ key: c.key, title: label(c.label, locale), image: c.image, photo: null, swatch: null, href: c.href })),
  ].slice(0, 4);

  return (
    <div className={`${base.home} ${styles.page}`}>
      <nav aria-label={t.trail} className={styles.trail}>
        <Link href="/market">{t.home}</Link><span aria-hidden="true">&gt;</span><span aria-current="page">{name}</span>
      </nav>

      <section className={styles.lead} aria-labelledby="cat-title">
        <div className={styles.banner}>
          <div className={styles.bannerImg}>{category.image ? <Image src={category.image} alt="" fill priority sizes="(max-width: 900px) 100vw, 800px" unoptimized={isSiteMediaSrc(category.image)} /> : null}</div>
          <div className={styles.bannerCopy}>
            <h1 id="cat-title">{name}</h1>
          </div>
        </div>
        {items.length > 0 ? (
          <>
            <ul className={styles.minis}>
              {items.slice(0, 3).map((p) => (
                <li key={p.slug}>
                  <Link href={productPagePath(p.slug, p.product_type_key)}>
                    <span className={styles.miniImg}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- media Worker / no-store proxy; next/image would re-cache it */}
                      {p.image_id ? <img src={imageSrc(p.image_id)} alt="" loading="lazy" decoding="async" /> : null}
                    </span>
                    <span className={styles.miniText}>
                      <span>{nameOf(p, locale)}</span>
                      <span><b>{p.from_price_egp === null ? "" : fmtEgp(Number(p.from_price_egp), locale)}</b></span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <a href="#cat-products" className={styles.discover}>{t.discover} <CaretRightIcon size={16} className={styles.flip} aria-hidden="true" /></a>
          </>
        ) : null}
      </section>

      {[tiles.slice(0, 2), tiles.slice(2)].filter((pair) => pair.length > 0).map((pair, row) => (
        <ul key={row} className={styles.tiles}>
          {pair.map((tile) => (
            <li key={tile.key}>
              <Link href={tile.href}>
                <span className={styles.tileCopy}>
                  <strong>{tile.title}</strong>
                  <small>{t.shop} <ArrowRightIcon size={14} className={styles.flip} aria-hidden="true" /></small>
                </span>
                <span className={styles.tileImg} style={tile.swatch ? { background: tile.swatch } : undefined}>
                  {tile.image ? <Image src={tile.image} alt="" fill sizes="(max-width: 900px) 50vw, 360px" unoptimized={isSiteMediaSrc(tile.image)} /> : null}
                  {/* eslint-disable-next-line @next/next/no-img-element -- media Worker / no-store proxy; next/image would re-cache it */}
                  {tile.photo ? <img src={imageSrc(tile.photo)} alt="" loading="lazy" decoding="async" /> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ))}

      {items.length > 0 ? (
        <section className={styles.block} aria-labelledby="cat-picks">
          <h2 id="cat-picks">{t.picks}</h2>
          {rail(items, t.picks)}
        </section>
      ) : (
        <p className={styles.empty}>{t.none}</p>
      )}

      <div id="cat-products" className={styles.catalog}>{items.length > 0 ? children : null}</div>

      {others.length > 0 ? (
        <section className={styles.block} aria-labelledby="cat-others">
          <h2 id="cat-others">{t.others}</h2>
          {rail(others, t.others)}
        </section>
      ) : null}
    </div>
  );
}
