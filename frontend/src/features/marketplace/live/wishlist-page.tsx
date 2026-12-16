"use client";

import { HeartIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { wishlistItemsAction, type WishlistItems } from "@/server/actions/marketplace-wishlist";
import type { Locale } from "../marketplace-types";
import { LazyAuthGate } from "./auth-gate-lazy";
import { MarketplaceImagesProvider } from "./image-urls";
import { ProductCard } from "./product-card";
import { rememberPlace } from "./return-to-place";
import { wishlistCopy } from "./wishlist-copy";
import { useCollections } from "./wishlist-collections";
import { useWishlist } from "./wishlist-store";
import styles from "./wishlist.module.css";

const RETURN = "/market/wishlist";

export function WishlistPage({ locale }: { locale: Locale }) {
  const t = wishlistCopy[locale];
  const { ready, signedIn, slugs, remove } = useWishlist();
  const { collections, create, remove: removeCollection, assign, of } = useCollections();
  const [data, setData] = useState<(WishlistItems & { asked: string[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  // the dialog opens when a guest presses something, never by itself
  const [gate, setGate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<keyof typeof t.collectionErrors | null>(null);
  const [shown, setShown] = useState<string>("all");
  // ask again only for something not asked about yet; removing a product needs no request
  const unasked = slugs.filter((s) => !data?.asked.includes(s)).join(",");

  const load = useCallback(async (asked: string[]) => {
    setFailed(false);
    try {
      const result = await wishlistItemsAction(asked);
      setData({ ...result, asked });
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (ready && unasked) void load([...slugs]);
    // `unasked` stands for the slugs that matter here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, unasked, load]);

  const ask = () => {
    rememberPlace();
    setGate(true);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = create(name);
    if (result === "created") {
      setName("");
      setNameError(null);
      setCreating(false);
    } else setNameError(result);
  };

  const active = collections.find((c) => c.id === shown);
  const wanted = active ? slugs.filter((s) => active.slugs.includes(s)) : slugs;
  const items = wanted.map((s) => data?.items.find((item) => item.slug === s)).filter((item) => item !== undefined);
  const gone = data ? slugs.filter((s) => data.missing.includes(s)) : [];

  const heading = (
    <div className={styles.headRow}>
      <h1 data-plain>{t.title}{ready && signedIn && slugs.length > 0 ? ` (${slugs.length})` : ""}</h1>
      {creating && signedIn ? (
        <form className={styles.newForm} onSubmit={submit}>
          <input value={name} maxLength={40} autoFocus aria-label={t.collectionName} placeholder={t.collectionName} onChange={(e) => setName(e.target.value)} />
          <button type="submit">{t.createIt}</button>
          <button type="button" onClick={() => { setCreating(false); setNameError(null); }}>{t.cancel}</button>
          {nameError ? <p role="alert" className={styles.formError}>{t.collectionErrors[nameError]}</p> : null}
        </form>
      ) : (
        <button type="button" className={styles.pill} onClick={() => (signedIn ? setCreating(true) : ask())}>
          <PlusIcon size={18} weight="bold" aria-hidden="true" />{t.newCollection}
        </button>
      )}
    </div>
  );

  const emptyState = (
    <div className={styles.state}>
      <HeartIcon size={56} aria-hidden="true" />
      <h2>{t.emptyTitle}</h2>
      <p>{t.emptyBody}</p>
      {signedIn ? <Link href="/market" className={styles.cta}>{t.startAdding}</Link> : <button type="button" className={styles.cta} onClick={ask}>{t.startAdding}</button>}
    </div>
  );

  let body;
  if (failed) {
    body = <div className={styles.state} role="alert"><p>{t.failed}</p><button type="button" className={styles.cta} onClick={() => load([...slugs])}>{t.retry}</button></div>;
  } else if (!ready || (slugs.length > 0 && unasked)) {
    body = <div className={styles.state} role="status"><p>{t.loading}</p></div>;
  } else if (slugs.length === 0) {
    body = emptyState;
  } else {
    body = (
      <MarketplaceImagesProvider images={data?.images ?? {}}>
        {gone.length > 0 ? (
          <p className={styles.gone}>{t.gone(gone.length)}<button type="button" onClick={() => gone.forEach(remove)}>{t.clearGone}</button></p>
        ) : null}
        {collections.length > 0 ? (
          <ul className={styles.chips}>
            <li><button type="button" className={styles.chip} aria-pressed={shown === "all"} onClick={() => setShown("all")}>{t.allItems}</button></li>
            {collections.map((c) => (
              <li key={c.id} className={styles.chipRow}>
                <button type="button" className={styles.chip} aria-pressed={shown === c.id} onClick={() => setShown(c.id)}>{c.name} ({c.slugs.filter((s) => slugs.includes(s)).length})</button>
                {shown === c.id ? (
                  <button type="button" className={styles.remove} aria-label={t.deleteCollection(c.name)} title={t.deleteCollection(c.name)} onClick={() => { removeCollection(c.id); setShown("all"); }}>
                    <TrashIcon size={18} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {items.length === 0 ? <p className={styles.softState}>{t.emptyCollection}</p> : null}
        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={item.slug}>
              <ProductCard item={item} locale={locale} />
              {collections.length > 0 ? (
                <label className={styles.assign}>
                  <span>{t.collectionLabel}</span>
                  <select value={of(item.slug) ?? ""} onChange={(e) => assign(item.slug, e.target.value || null)}>
                    <option value="">{t.noCollection}</option>
                    {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              ) : null}
            </li>
          ))}
        </ul>
      </MarketplaceImagesProvider>
    );
  }

  return (
    <div className={styles.page}>
      {heading}
      {body}
      {gate && !signedIn ? <LazyAuthGate locale={locale} returnTo={RETURN} reason="account" onClose={() => setGate(false)} /> : null}
    </div>
  );
}
