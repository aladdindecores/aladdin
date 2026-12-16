"use client";

import { HeartIcon } from "@phosphor-icons/react";
import { useCallback, useState } from "react";
import type { Locale } from "../marketplace-types";
import { LazyAuthGate } from "./auth-gate-lazy";
import { rememberPlace } from "./return-to-place";
import { SavedPopup } from "./saved-popup";
import { wishlistCopy } from "./wishlist-copy";
import { rememberPendingWish, useWishlist } from "./wishlist-store";
import styles from "./wishlist.module.css";

/** The heart: round on a product card, a labelled button on the product page. */
export function WishlistButton({ slug, title, locale, wide = false, imageId }: { slug: string; title: string; locale: Locale; wide?: boolean; imageId?: string | null }) {
  const t = wishlistCopy[locale];
  const { has, toggle, signedIn } = useWishlist();
  const [full, setFull] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const saved = has(slug);
  const [popup, setPopup] = useState(false);
  const closePopup = useCallback(() => setPopup(false), []);
  return (
    <>
      <button
        type="button"
        className={wide ? styles.wide : styles.heart}
        aria-pressed={saved}
        aria-label={saved ? t.remove(title) : t.add(title)}
        title={saved ? t.saved : t.save}
        onClick={() => {
          const result = toggle(slug);
          setFull(result === "full");
          setPopup(result === "added");
          if (result !== "sign_in") return;
          rememberPendingWish(slug);
          setAsking(rememberPlace());
        }}
      >
        <HeartIcon size={wide ? 20 : 22} weight={saved ? "fill" : "regular"} aria-hidden="true" />
        {wide ? <span>{saved ? t.saved : t.save}</span> : null}
      </button>
      {popup ? <SavedPopup open={saved} slug={slug} title={title} locale={locale} imageId={imageId} onClose={closePopup} /> : null}
      {full ? <p role="status" className={styles.note}>{t.full}</p> : null}
      {asking && !signedIn ? <LazyAuthGate locale={locale} returnTo={asking} onClose={() => setAsking(null)} /> : null}
    </>
  );
}
