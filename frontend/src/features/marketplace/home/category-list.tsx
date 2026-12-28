"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/ui/controls";
import { fmtNum } from "../live/live-copy";
import { catalogHref, type CatalogParams } from "../live/live-catalog";
import { PUBLIC_PAGE_SIZE, type Facets, type PublicPage, type PublicSort } from "../live/public-contract";
import { ProductCard } from "../live/product-card";
import type { Locale } from "../marketplace-types";
import styles from "./category-page.module.css";

const copy = {
  ar: { filters: "الفلاتر", brand: "الماركة", price: "السعر (ج.م)", min: "من", max: "إلى", apply: "طبّق", clear: "امسح الفلاتر", sort: "الترتيب", newest: "الأحدث", low: "السعر: من الأقل", high: "السعر: من الأعلى", found: "منتج", empty: "مفيش منتجات مطابقة.", prev: "السابق", next: "التالي" },
  en: { filters: "Filters", brand: "Brand", price: "Price (EGP)", min: "From", max: "To", apply: "Apply", clear: "Clear filters", sort: "Sort", newest: "Newest", low: "Price: low to high", high: "Price: high to low", found: "products", empty: "No matching products.", prev: "Previous", next: "Next" },
} as const;

/** The filtered list of one product type: side filters and grid. Every filter is a URL parameter the server answers. */
export function CategoryList({ locale, name, params, page, facets }: { locale: Locale; name: string; params: CatalogParams; page: PublicPage | null; facets: Facets }) {
  const t = copy[locale];
  const router = useRouter();
  const [min, setMin] = useState(params.priceMin?.toString() ?? "");
  const [max, setMax] = useState(params.priceMax?.toString() ?? "");
  const go = (patch: Partial<CatalogParams>) => router.push(catalogHref(params, patch), { scroll: false });
  const of = (o: { name_ar: string; name_en: string }) => (locale === "ar" ? o.name_ar : o.name_en) || o.name_ar || o.name_en;
  const toggled = (list: string[], key: string) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key].sort());
  const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));
  const total = page ? Number(page.total) : 0;
  const pages = Math.max(1, Math.ceil(total / PUBLIC_PAGE_SIZE));
  const filtered = params.brands.length > 0 || params.priceMin !== null || params.priceMax !== null || Object.values(params.attrs).some((v) => v.length);
  return (
    <>
      <aside className={styles.filters} aria-label={t.filters}>
        {facets.filters.map((f) => (
          <fieldset key={f.key}>
            <legend>{of(f)}</legend>
            {f.options.map((o) => (
              <label key={o.key}>
                <input type="checkbox" checked={(params.attrs[f.key] ?? []).includes(o.key)} onChange={() => go({ attrs: { ...params.attrs, [f.key]: toggled(params.attrs[f.key] ?? [], o.key) } })} />
                {of(o)}
              </label>
            ))}
          </fieldset>
        ))}
        {facets.brands.length > 0 ? (
          <fieldset>
            <legend>{t.brand}</legend>
            {facets.brands.map((b) => (
              <label key={b.key}>
                <input type="checkbox" checked={params.brands.includes(b.key)} onChange={() => go({ brands: toggled(params.brands, b.key) })} />
                {b.name}
              </label>
            ))}
          </fieldset>
        ) : null}
        <form onSubmit={(e) => { e.preventDefault(); go({ priceMin: num(min), priceMax: num(max) }); }}>
          <fieldset>
            <legend>{t.price}</legend>
            <div className={styles.range}>
              <input type="number" min={0} inputMode="numeric" aria-label={t.min} placeholder={t.min} value={min} onChange={(e) => setMin(e.target.value)} />
              <input type="number" min={0} inputMode="numeric" aria-label={t.max} placeholder={t.max} value={max} onChange={(e) => setMax(e.target.value)} />
            </div>
            <button type="submit">{t.apply}</button>
          </fieldset>
        </form>
        {filtered ? <button type="button" onClick={() => { setMin(""); setMax(""); go({ attrs: {}, brands: [], priceMin: null, priceMax: null }); }}>{t.clear}</button> : null}
      </aside>
      <section className={styles.results} aria-label={name}>
        <div className={styles.toolbar}>
          <p role="status"><b>{name}</b> ({fmtNum(total, locale)} {t.found})</p>
          <div className={styles.sort}><span aria-hidden="true">{t.sort}</span>
            <Select size="compact" aria-label={t.sort} value={params.sort} onChange={(e) => go({ sort: e.target.value as PublicSort })}>
              <option value="newest">{t.newest}</option>
              <option value="price_asc">{t.low}</option>
              <option value="price_desc">{t.high}</option>
            </Select>
          </div>
        </div>
        {page && page.items.length > 0 ? (
          <ul className={styles.grid}>{page.items.map((item) => <li key={item.slug}><ProductCard item={item} locale={locale} place={params.place} /></li>)}</ul>
        ) : (
          <p className={styles.empty}>{t.empty}</p>
        )}
        {pages > 1 ? (
          <div className={styles.pager}>
            <button type="button" disabled={params.page <= 1} onClick={() => go({ page: params.page - 1 })}>{t.prev}</button>
            <span>{fmtNum(params.page, locale)} / {fmtNum(pages, locale)}</span>
            <button type="button" disabled={params.page >= pages} onClick={() => go({ page: params.page + 1 })}>{t.next}</button>
          </div>
        ) : null}
      </section>
    </>
  );
}
