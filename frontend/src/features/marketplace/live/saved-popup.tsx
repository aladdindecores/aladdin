"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "../marketplace-types";
import { useMarketplaceImageSrc } from "./image-urls";
import { useCollections } from "./wishlist-collections";
import { wishlistCopy } from "./wishlist-copy";
import styles from "./wishlist.module.css";

const SHOW_MS = 6000;
const LEAVE_MS = 250;

/** The one column at the bottom of the screen that every popup sits in, so two saves show one above the other. */
function savedStack(): Element {
  const root = document.querySelector("[data-market-root]") ?? document.body;
  let stack = root.querySelector(":scope > [data-saved-stack]");
  if (!stack) {
    stack = document.createElement("div");
    stack.setAttribute("data-saved-stack", "");
    stack.className = styles.stack ?? "";
    root.appendChild(stack);
  }
  return stack;
}

/** The card at the bottom of the screen after the heart saves a product: where it went, and «Change» to file it elsewhere. */
export function SavedPopup({ open, slug, title, locale, imageId, onClose }: { open: boolean; slug: string; title: string; locale: Locale; imageId?: string | null; onClose: () => void }) {
  const t = wishlistCopy[locale];
  const imageSrc = useMarketplaceImageSrc();
  const { collections, create, assign, of } = useCollections();
  const [host] = useState(savedStack);
  const [expired, setExpired] = useState(false);
  const leaving = !open || expired;
  const [picking, setPicking] = useState(false);
  const [held, setHeld] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<keyof typeof t.collectionErrors | null>(null);
  const current = of(slug);
  const listName = collections.find((c) => c.id === current)?.name ?? t.allSaved;

  useEffect(() => {
    if (picking || held || leaving) return;
    const timer = window.setTimeout(() => setExpired(true), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [picking, held, leaving]);

  // stays mounted while it fades out
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(onClose, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, onClose]);

  const choose = (id: string | null) => { assign(slug, id); setPicking(false); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = create(name, slug);
    if (result !== "created") return setError(result);
    setName("");
    setError(null);
    setPicking(false);
  };

  return createPortal(
    // a portal still bubbles to the product card in React, which would open the product
    <div className={styles.saved} data-leaving={leaving || undefined} onClick={(e) => e.stopPropagation()} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}>
      <div className={styles.savedRow}>
        {imageId ? (
          // eslint-disable-next-line @next/next/no-img-element -- media Worker / no-store proxy, as on the cards
          <img src={imageSrc(imageId, "card")} alt="" />
        ) : null}
        <div role="status">
          <p>{t.savedTo} <strong>{listName}</strong></p>
          <Link href="/market/wishlist">{t.viewList} <span aria-hidden="true">{locale === "ar" ? "‹" : "›"}</span></Link>
        </div>
        <button type="button" className={styles.savedChange} aria-expanded={picking} aria-label={`${t.change}: ${title}`} onClick={() => setPicking(!picking)}>{t.change}</button>
      </div>
      {picking ? (
        <div className={styles.savedPick}>
          <ul>
            <li><button type="button" aria-pressed={current === null} onClick={() => choose(null)}>{t.allSaved}</button></li>
            {collections.map((c) => <li key={c.id}><button type="button" aria-pressed={current === c.id} onClick={() => choose(c.id)}>{c.name}</button></li>)}
          </ul>
          <form onSubmit={submit}>
            <input value={name} maxLength={40} aria-label={t.collectionName} placeholder={t.newName} onChange={(e) => setName(e.target.value)} />
            <button type="submit">{t.createIt}</button>
          </form>
          {error ? <p role="alert" className={styles.formError}>{t.collectionErrors[error]}</p> : null}
        </div>
      ) : null}
    </div>,
    host,
  );
}
