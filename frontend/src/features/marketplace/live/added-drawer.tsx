"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import type { Locale } from "../marketplace-types";
import { liveCartCopy } from "./live-cart-copy";
import styles from "./added-drawer.module.css";

const subscribeNothing = () => () => undefined;

/**
 * Noon's "Added to cart" panel: after Add to cart a panel slides in from the side with the product, a View cart button and
 * Continue shopping; a click anywhere outside it, Escape or Continue shopping closes it. It is always in the page and only
 * slides, so the transition runs both ways; while closed it is `inert` (nothing in it can be focused or read).
 */
export function AddedDrawer({ open, onClose, title, image, locale }: { open: boolean; onClose: () => void; title: string; image: string | null; locale: Locale }) {
  const c = liveCartCopy[locale];
  const panel = useRef<HTMLDivElement>(null);
  // drawn straight under <body>, so no header or sticky bar of the page can sit above it
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    return () => document.removeEventListener("keydown", key);
  }, [open, onClose]);
  if (!mounted) return null;
  return createPortal(
    <div className={styles.root} data-open={open ? "" : undefined}>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
      <div ref={panel} className={styles.panel} role="dialog" aria-modal="true" aria-label={c.addedToCart} inert={!open}>
        <button type="button" className={styles.close} onClick={onClose} aria-label={c.continueShopping}>
          <XIcon size={18} aria-hidden="true" />
        </button>
        <div className={styles.item}>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- media Worker / no-store proxy
            <img src={image} alt="" width={96} height={96} decoding="async" />
          ) : null}
          <div>
            <p className={styles.name}>{title}</p>
            <p className={styles.done} role="status">
              {c.addedToCart}
              <CheckIcon size={16} aria-hidden="true" />
            </p>
          </div>
        </div>
        <Link href="/market/cart" className={styles.primary}>{c.viewCart}</Link>
        <button type="button" className={styles.secondary} onClick={onClose}>{c.continueShopping}</button>
      </div>
    </div>,
    document.body,
  );
}
