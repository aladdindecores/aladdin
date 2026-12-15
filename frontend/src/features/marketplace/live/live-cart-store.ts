"use client";

import { useMemo, useSyncExternalStore } from "react";
import { clampQty, parseStoredCart } from "./cart-math";
import { CART_MAX_LINES, CART_MAX_QTY, type StoredCartLine } from "./public-contract";

/**
 * The guest cart of the LIVE Marketplace (DL-01: it lives in this browser). It only remembers which
 * product + variant and how many — named by public slug and SKU — and never a price, a stock level
 * or a delivery fee: those are asked of the database every time the cart is shown. No account, no
 * stock reservation, no payment.
 *
 * Read through useSyncExternalStore with an empty server snapshot so server and client markup agree
 * on first render (same reasoning as the preview cart store in ../marketplace-cart.tsx).
 */
export const LIVE_CART_KEY = "aladdin.marketplace.live-cart.v1";

/** Owner tag of the account the stored cart mirrors (set after the guest cart was merged; absent = still a guest cart). */
export const LIVE_CART_ACCOUNT_KEY = "aladdin.marketplace.live-cart.account.v1";
/** Set when the stored cart was changed on this device after it was last sent to the account. */
export const LIVE_CART_DIRTY_KEY = "aladdin.marketplace.live-cart.dirty.v1";

const SERVER_LINES: readonly StoredCartLine[] = Object.freeze([]);
let lines: readonly StoredCartLine[] = SERVER_LINES;
let loaded = false;
const listeners = new Set<() => void>();
/**
 * How many of a variant the showroom can supply, as the database last said (the cart's own price check). Never stored: it is asked again
 * on the next visit. It caps "+" and trims a cart line that is already above it, so the count can never pass what is available.
 */
const limits = new Map<string, number>();
let limitVersion = 0;
const limitKey = (slug: string, sku: string) => `${slug}\u0000${sku}`;
/** Called only for a change the buyer made on this device (not when an account cart is written into the store). */
const mutationListeners = new Set<() => void>();

export function onCartMutation(listener: () => void): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

function emit() {
  for (const l of listeners) l();
}

function read(): StoredCartLine[] {
  try {
    return parseStoredCart(window.localStorage.getItem(LIVE_CART_KEY));
  } catch {
    return [];
  }
}

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  lines = read();
}

function commit(next: readonly StoredCartLine[], fromAccount = false) {
  ensureLoaded();
  lines = next;
  try {
    window.localStorage.setItem(LIVE_CART_KEY, JSON.stringify(lines));
    if (!fromAccount && window.localStorage.getItem(LIVE_CART_ACCOUNT_KEY)) window.localStorage.setItem(LIVE_CART_DIRTY_KEY, "1");
  } catch {
    /* private mode / blocked storage: the cart then lives for this visit only */
  }
  emit();
  if (!fromAccount) for (const l of mutationListeners) l();
}

/** The stored cart as it is now (for the account sync). */
export function readCartLines(): StoredCartLine[] {
  ensureLoaded();
  return [...lines];
}

/** Puts the account cart into the store without marking it as a local change. */
export function writeAccountCartLines(next: readonly StoredCartLine[]) {
  commit(next.slice(0, CART_MAX_LINES), true);
}

function onStorage(e: StorageEvent) {
  if (e.key !== LIVE_CART_KEY) return;
  lines = read();
  loaded = true;
  emit();
}

function subscribe(listener: () => void): () => void {
  ensureLoaded();
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      // Nobody is watching: the next reader re-reads the stored cart (also keeps isolated tests independent).
      loaded = false;
    }
  };
}

const getSnapshot = (): readonly StoredCartLine[] => {
  ensureLoaded();
  return lines;
};
const getServerSnapshot = (): readonly StoredCartLine[] => SERVER_LINES;
const noopSubscribe = () => () => undefined;

export type AddResult = "added" | "cart_full";

/** The most this line may hold: the platform maximum, or fewer when the database said fewer are available. */
function capFor(slug: string, sku: string): number {
  const known = limits.get(limitKey(slug, sku));
  return known !== undefined && known >= 1 ? Math.min(CART_MAX_QTY, known) : CART_MAX_QTY;
}

function limitOf(slug: string, sku: string): number | null {
  return limits.get(limitKey(slug, sku)) ?? null;
}

/** Remembers the available count of a variant and trims a line that holds more than that. */
export function rememberCartLimit(slug: string, sku: string, available: number) {
  if (!Number.isFinite(available) || available < 0) return;
  ensureLoaded();
  limits.set(limitKey(slug, sku), Math.floor(available));
  limitVersion += 1;
  const cap = capFor(slug, sku);
  if (lines.some((l) => l.slug === slug && l.sku === sku && l.qty > cap)) {
    commit(lines.map((l) => (l.slug === slug && l.sku === sku && l.qty > cap ? { ...l, qty: cap } : l)));
  } else {
    emit();
  }
}

function add(slug: string, sku: string, qty = 1): AddResult {
  ensureLoaded();
  const existing = lines.find((l) => l.slug === slug && l.sku === sku);
  if (existing) {
    const next = Math.min(capFor(slug, sku), existing.qty + Math.max(1, qty));
    if (next !== existing.qty) commit(lines.map((l) => (l === existing ? { ...l, qty: next } : l)));
    return "added";
  }
  if (lines.length >= CART_MAX_LINES) return "cart_full";
  commit([...lines, { slug, sku, qty: clampQty(qty, capFor(slug, sku)) }]);
  return "added";
}

function setQty(slug: string, sku: string, qty: number) {
  ensureLoaded();
  commit(lines.map((l) => (l.slug === slug && l.sku === sku ? { ...l, qty: clampQty(qty, capFor(slug, sku)) } : l)));
}

function remove(slug: string, sku: string) {
  ensureLoaded();
  commit(lines.filter((l) => !(l.slug === slug && l.sku === sku)));
}

function clear() {
  commit([]);
}

export type LiveCart = {
  /** false while the page is being hydrated (the stored cart is not readable yet) */
  ready: boolean;
  lines: readonly StoredCartLine[];
  /** pieces in the cart (the number on the header icon) */
  count: number;
  add: typeof add;
  setQty: typeof setQty;
  remove: typeof remove;
  clear: typeof clear;
  has: (slug: string, sku: string) => boolean;
  /** how many the showroom can supply, once the database has said (null before that) */
  limitOf: (slug: string, sku: string) => number | null;
};

export function useLiveCart(): LiveCart {
  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const limitsSeen = useSyncExternalStore(subscribe, () => limitVersion, () => 0);
  return useMemo<LiveCart>(
    () => ({
      ready,
      lines: stored,
      count: stored.reduce((n, l) => n + l.qty, 0),
      add,
      setQty,
      remove,
      clear,
      has: (slug, sku) => stored.some((l) => l.slug === slug && l.sku === sku),
      limitOf,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- limitsSeen re-creates the object when a limit changes
    [stored, ready, limitsSeen],
  );
}
