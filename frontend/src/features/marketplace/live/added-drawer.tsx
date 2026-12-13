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
  // the latest onClose without re-running the effect below (which moves focus) on every render of the page
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? []);
    // Escape closes; Tab stays inside the panel, the page behind it is covered.
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab") return;
      const items = focusables();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length;
      e.preventDefault();
      items[next]?.focus();
    };
    document.addEventListener("keydown", key);
    focusables()[0]?.focus();
    return () => document.removeEventListener("keydown", key);
  }, [open]);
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
